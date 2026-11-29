/**
 * Graceful shutdown for agent turns (R-01 / T-067).
 *
 * Shutdown used to stop the channels while turns were still streaming into them,
 * and turns queued behind the concurrency cap simply never ran: the message was
 * acknowledged and then lost. `RunDrain` tracks every accepted turn from the
 * moment it is queued, so shutdown can:
 *
 *  1. stop accepting new turns (and report not-ready on `/readyz`);
 *  2. wait, up to a deadline, for running *and* queued turns to finish;
 *  3. past the deadline, abort what is still running and hand back the turns
 *     that never started so the caller can fail them visibly.
 */

export const DEFAULT_SHUTDOWN_DRAIN_MS = 8_000;

export function resolveDrainTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.ANVIO_SHUTDOWN_DRAIN_MS ?? '', 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_SHUTDOWN_DRAIN_MS;
}

export interface DrainResult {
  /** True when every tracked turn settled before the deadline. */
  drained: boolean;
  /** Sessions whose running turn was aborted at the deadline. */
  aborted: string[];
  /** Sessions whose turn was still queued at the deadline and never started. */
  notStarted: string[];
}

interface TrackedRun {
  sessionId: string;
  started: boolean;
  done: Promise<void>;
}

export class RunDrain {
  private draining = false;
  private closedFlag = false;
  private readonly runs = new Set<TrackedRun>();

  /** False once shutdown has begun; new turns must be refused. */
  get accepting(): boolean {
    return !this.draining;
  }

  get isDraining(): boolean {
    return this.draining;
  }

  /** True once a drain hit its deadline: turns still queued must not start. */
  get closed(): boolean {
    return this.closedFlag;
  }

  get pending(): number {
    return this.runs.size;
  }

  /**
   * Track a turn from the moment it is accepted. `job` receives `markStarted`,
   * which it calls once the turn holds a run slot and begins executing.
   */
  track(sessionId: string, job: (markStarted: () => void) => Promise<void>): Promise<void> {
    const entry: TrackedRun = { sessionId, started: false, done: Promise.resolve() };
    const done = job(() => {
      entry.started = true;
    });
    entry.done = done.then(
      () => undefined,
      () => undefined,
    );
    this.runs.add(entry);
    void entry.done.then(() => this.runs.delete(entry));
    return done;
  }

  /**
   * Stop accepting, wait for tracked turns, then abort stragglers.
   * `abort` is called once per session whose turn is still running at the deadline.
   */
  async drain(
    timeoutMs: number,
    abort: (sessionId: string) => Promise<void> | void,
  ): Promise<DrainResult> {
    this.draining = true;
    if (this.runs.size === 0) return { drained: true, aborted: [], notStarted: [] };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref?.();
    });
    const settled = Promise.all([...this.runs].map((r) => r.done)).then(() => true as const);
    const drained = await Promise.race([settled, deadline]);
    if (timer) clearTimeout(timer);
    if (drained) return { drained: true, aborted: [], notStarted: [] };

    this.closedFlag = true;
    const remaining = [...this.runs];
    const aborted = [...new Set(remaining.filter((r) => r.started).map((r) => r.sessionId))];
    const notStarted = [...new Set(remaining.filter((r) => !r.started).map((r) => r.sessionId))];
    await Promise.allSettled(aborted.map((sessionId) => abort(sessionId)));
    return { drained: false, aborted, notStarted };
  }
}
