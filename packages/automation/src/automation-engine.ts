import type { AutomationDefinition } from '@anvio/core';
import { parseAutomationDefinition } from '@anvio/core';
import { EventSubjects } from '@anvio/events';
import type { FilesystemStorageProvider } from '@anvio/storage';
import { parse as parseYaml } from 'yaml';
import { cronMatches, cronMinuteKey } from './cron-parser.js';
import type { ActionExecutor } from './action-executor.js';
import { FilesystemAutomationStateStore } from './filesystem-state-store.js';

type CronTrigger = Extract<AutomationDefinition['spec']['trigger'], { type: 'cron' }>;

export interface AutomationEventBus {
  subscribeCore(
    subject: string,
    handler: (event: { data: unknown }) => Promise<void>,
  ): Promise<() => void>;
  publish(subject: string, type: string, data: unknown): Promise<void>;
}

export interface AutomationEngineOptions {
  userId: string;
  eventBus: AutomationEventBus;
}

/** How far back `catchUp` looks for missed runs. */
const MAX_CATCH_UP_MS = 7 * 24 * 60 * 60_000;
const MINUTE_MS = 60_000;

/**
 * Minute-resolution cron. Two policies apply per automation (T-027):
 *
 * - Overlap: a run that is still going when the next one is due makes that next
 *   run skip. It is not caught up later.
 * - Misfire: minutes missed while the process was down or asleep are skipped, or,
 *   with `catchUp: true`, run late: the latest `maxCatchUp` of them, oldest first.
 */
export class CronScheduler {
  private readonly running = new Set<string>();
  /** Last minute looked at, per automation; missed minutes are the ones after it. */
  private readonly checkedAt = new Map<string, Date>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private automations: AutomationDefinition[] = [];

  constructor(
    private readonly stateStore: FilesystemAutomationStateStore,
    private readonly onTrigger: (
      automation: AutomationDefinition,
      scheduledAt: Date,
    ) => Promise<void>,
  ) {}

  setAutomations(automations: AutomationDefinition[]): void {
    this.automations = automations.filter(
      (a) => a.metadata.enabled && a.spec.trigger.type === 'cron',
    );
  }

  start(intervalMs = 60_000): void {
    this.stop();
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now = new Date()): Promise<string[]> {
    const triggered: string[] = [];
    for (const automation of this.automations) {
      const trigger = automation.spec.trigger;
      if (trigger.type !== 'cron') continue;
      const slug = automation.metadata.slug;
      // One automation's failure (bad timezone, storage error, executor throwing)
      // used to reject the whole tick and skip every automation after it.
      try {
        const due = await this.dueRuns(slug, trigger, now);
        if (due.length === 0) continue;
        if (this.running.has(slug)) {
          console.warn(
            `[automation] cron run of "${slug}" skipped: the previous run is still going`,
          );
          continue;
        }
        this.running.add(slug);
        try {
          for (const scheduledAt of due) await this.onTrigger(automation, scheduledAt);
        } finally {
          this.running.delete(slug);
        }
        triggered.push(slug);
      } catch (error) {
        console.error(
          `[automation] cron run of "${slug}" failed:`,
          error instanceof Error ? (error.stack ?? error.message) : error,
        );
      }
    }
    return triggered;
  }

  /** Scheduled times to run now: missed ones allowed by `catchUp`, then this minute. */
  private async dueRuns(slug: string, trigger: CronTrigger, now: Date): Promise<Date[]> {
    const checkedAt = this.checkedAt.get(slug);
    this.checkedAt.set(slug, now);
    const matchesNow = cronMatches(trigger.schedule, now, trigger.timezone);
    if (!matchesNow && !trigger.catchUp) return [];

    const { lastRunAt } = await this.stateStore.get(slug);
    const lastRun = lastRunAt ? new Date(lastRunAt) : undefined;
    const due: Date[] = [];
    if (
      matchesNow &&
      !(
        lastRun && cronMinuteKey(lastRun, trigger.timezone) === cronMinuteKey(now, trigger.timezone)
      )
    ) {
      due.push(now);
    }

    // Without an earlier run there is nothing to have missed.
    const since = checkedAt ?? lastRun;
    if (trigger.catchUp && since) {
      const thisMinute = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
      const oldest = Math.max(since.getTime(), thisMinute - MAX_CATCH_UP_MS);
      const missed: Date[] = [];
      for (
        let at = thisMinute - MINUTE_MS;
        at > oldest && missed.length < trigger.maxCatchUp;
        at -= MINUTE_MS
      ) {
        const minute = new Date(at);
        if (cronMatches(trigger.schedule, minute, trigger.timezone)) missed.unshift(minute);
      }
      due.unshift(...missed);
    }
    return due;
  }

  listCronAutomations(): AutomationDefinition[] {
    return this.automations;
  }
}

export class AutomationRegistry {
  constructor(private readonly storage: FilesystemStorageProvider) {}

  async loadAll(): Promise<AutomationDefinition[]> {
    const files = await this.storage.list('automations');
    const automations: AutomationDefinition[] = [];

    for (const file of files.filter(
      (f) => (f.endsWith('.yaml') || f.endsWith('.yml')) && !f.includes('_state'),
    )) {
      const raw = await this.storage.read(file);
      if (!raw) continue;
      // One malformed file used to throw out of start() and abort platform boot.
      try {
        automations.push(parseAutomationDefinition(parseYaml(raw)));
      } catch (error) {
        console.error(
          `[automation] skipping invalid automation ${file}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    return automations;
  }

  async get(slug: string): Promise<AutomationDefinition | null> {
    for (const ext of ['yaml', 'yml']) {
      const raw = await this.storage.read(`automations/${slug}.${ext}`);
      if (raw) return parseAutomationDefinition(parseYaml(raw));
    }
    return null;
  }
}

export class AutomationEngine {
  private cronScheduler: CronScheduler;
  private unsubscribers: Array<() => void | Promise<void>> = [];

  constructor(
    private readonly registry: AutomationRegistry,
    private readonly stateStore: FilesystemAutomationStateStore,
    private readonly actionExecutor: ActionExecutor,
    private readonly options: AutomationEngineOptions,
  ) {
    this.cronScheduler = new CronScheduler(stateStore, (automation, scheduledAt) =>
      this.runAutomation(automation, undefined, scheduledAt),
    );
  }

  async start(): Promise<void> {
    await this.stop();
    const automations = await this.registry.loadAll();
    this.cronScheduler.setAutomations(automations);

    for (const automation of automations) {
      if (!automation.metadata.enabled) continue;
      await this.subscribeAutomation(automation);
    }

    this.cronScheduler.start();
  }

  async stop(): Promise<void> {
    this.cronScheduler.stop();
    for (const unsub of this.unsubscribers) await unsub();
    this.unsubscribers = [];
  }

  async run(slug: string, force = false): Promise<void> {
    const automation = await this.registry.get(slug);
    if (!automation) throw new Error(`Automation not found: ${slug}`);
    if (!automation.metadata.enabled && !force) throw new Error(`Automation disabled: ${slug}`);
    await this.runAutomation(automation);
  }

  async list(): Promise<AutomationDefinition[]> {
    return this.registry.loadAll();
  }

  getCronScheduler(): CronScheduler {
    return this.cronScheduler;
  }

  private async subscribeAutomation(automation: AutomationDefinition): Promise<void> {
    const trigger = automation.spec.trigger;
    if (trigger.type === 'event') {
      const unsub = await this.options.eventBus.subscribeCore(trigger.event, async (event) => {
        if (
          trigger.filter &&
          !matchesFilter(trigger.filter, event.data as Record<string, unknown>)
        ) {
          return;
        }
        await this.runAutomation(automation, event.data as Record<string, unknown>);
      });
      this.unsubscribers.push(unsub);
    }

    if (trigger.type === 'goal') {
      const subjectMap = {
        'goal.created': EventSubjects.GOAL_CREATED,
        'goal.completed': EventSubjects.GOAL_COMPLETED,
        'goal.progress.updated': EventSubjects.GOAL_PROGRESS_UPDATED,
      } as const;
      const subject = subjectMap[trigger.event];
      const unsub = await this.options.eventBus.subscribeCore(subject, async (event) => {
        const data = event.data as { goalSlug?: string };
        if (trigger.goalSlug && trigger.goalSlug !== data.goalSlug) return;
        await this.runAutomation(automation, data as Record<string, unknown>);
      });
      this.unsubscribers.push(unsub);
    }
  }

  private async runAutomation(
    automation: AutomationDefinition,
    eventPayload?: Record<string, unknown>,
    scheduledAt?: Date,
  ): Promise<void> {
    const slug = automation.metadata.slug;
    await this.options.eventBus.publish(
      EventSubjects.AUTOMATION_STARTED,
      'anvio.automation.started',
      { slug },
    );

    const result = await this.actionExecutor.execute(automation, {
      userId: this.options.userId,
      eventPayload,
    });

    // Record the scheduled minute, not completion time: a run that crosses into
    // the next minute must not make that minute look already handled.
    await this.stateStore.recordRun(
      slug,
      result.status === 'completed' ? 'completed' : 'failed',
      scheduledAt,
    );

    if (result.status === 'completed') {
      await this.options.eventBus.publish(
        EventSubjects.AUTOMATION_COMPLETED,
        'anvio.automation.completed',
        { slug },
      );
      await this.options.eventBus.publish(
        EventSubjects.WORKFLOW_COMPLETED,
        'anvio.workflow.completed',
        { workflowId: slug, status: 'completed' },
      );
    } else {
      await this.options.eventBus.publish(
        EventSubjects.AUTOMATION_FAILED,
        'anvio.automation.failed',
        {
          slug,
          error: result.error,
        },
      );
    }
  }
}

function matchesFilter(filter: Record<string, string>, payload: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, expected]) => String(payload[key] ?? '') === expected);
}

export function createAutomationEngine(deps: {
  storage: FilesystemStorageProvider;
  actionExecutor: ActionExecutor;
  userId: string;
  eventBus: AutomationEventBus;
}): AutomationEngine {
  return new AutomationEngine(
    new AutomationRegistry(deps.storage),
    new FilesystemAutomationStateStore(deps.storage),
    deps.actionExecutor,
    { userId: deps.userId, eventBus: deps.eventBus },
  );
}
