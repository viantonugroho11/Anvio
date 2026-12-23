import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAutomationDefinition } from '@anvio/core';
import { CronScheduler } from './automation-engine.js';
import type { FilesystemAutomationStateStore } from './filesystem-state-store.js';

const at = (time: string) => new Date(`2027-02-24T${time}:00Z`);

function setup(
  trigger: { schedule: string; catchUp?: boolean; maxCatchUp?: number },
  lastRunAt: Date | null = null,
) {
  const state = { lastRunAt: lastRunAt?.toISOString() ?? null };
  const store = {
    get: async (slug: string) => ({ slug, lastStatus: 'completed', runCount: 0, ...state }),
  } as unknown as FilesystemAutomationStateStore;
  const ran: string[] = [];
  let block: Promise<void> | undefined;
  const scheduler = new CronScheduler(store, async (_automation, scheduledAt) => {
    ran.push(scheduledAt.toISOString().slice(11, 16));
    await block;
    state.lastRunAt = scheduledAt.toISOString();
  });
  scheduler.setAutomations([
    parseAutomationDefinition({
      apiVersion: 'anvio.io/v1',
      kind: 'Automation',
      metadata: { slug: 'job', enabled: true },
      spec: {
        trigger: { type: 'cron', timezone: 'UTC', ...trigger },
        action: { type: 'agent', agent: 'a', input: 'x' },
      },
    }),
  ]);
  return { scheduler, ran, blockOn: (p: Promise<void> | undefined) => (block = p) };
}

describe('CronScheduler overlap and misfire (T-027)', () => {
  afterEach(() => void vi.restoreAllMocks());

  it('skips a run while the previous one is still going, and does not catch it up', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { scheduler, ran, blockOn } = setup({ schedule: '* * * * *', catchUp: true });
    let release!: () => void;
    blockOn(new Promise<void>((resolve) => (release = resolve)));
    const slow = scheduler.tick(at('10:00'));
    await vi.waitFor(() => expect(ran).toEqual(['10:00']));
    expect(await scheduler.tick(at('10:01'))).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    release();
    blockOn(undefined);
    await slow;
    await scheduler.tick(at('10:02'));
    expect(ran).toEqual(['10:00', '10:02']);
  });

  it('drops missed runs by default', async () => {
    const { scheduler, ran } = setup({ schedule: '0 * * * *' }, at('06:00'));
    expect(await scheduler.tick(at('09:30'))).toEqual([]);
    expect(ran).toEqual([]);
  });

  it('catches up the latest missed runs after downtime, oldest first, once', async () => {
    const { scheduler, ran } = setup(
      { schedule: '0 * * * *', catchUp: true, maxCatchUp: 2 },
      at('05:00'),
    );
    await scheduler.tick(at('09:30'));
    expect(ran).toEqual(['08:00', '09:00']);
    await scheduler.tick(at('09:31'));
    await scheduler.tick(at('10:00'));
    expect(ran).toEqual(['08:00', '09:00', '10:00']);
  });

  it('catches up a minute the timer slept through', async () => {
    const { scheduler, ran } = setup({ schedule: '15 * * * *', catchUp: true });
    await scheduler.tick(at('10:14'));
    await scheduler.tick(at('10:16'));
    expect(ran).toEqual(['10:15']);
  });

  it('has nothing to catch up on the first ever run', async () => {
    const { scheduler, ran } = setup({ schedule: '0 * * * *', catchUp: true, maxCatchUp: 5 });
    await scheduler.tick(at('09:30'));
    expect(ran).toEqual([]);
  });

  it('bounds the look-back so a rare schedule stays cheap', async () => {
    const { scheduler, ran } = setup(
      { schedule: '0 0 1 1 *', catchUp: true },
      new Date('2020-06-01T00:00:00Z'),
    );
    const started = performance.now();
    await scheduler.tick(at('09:30'));
    expect(ran).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
