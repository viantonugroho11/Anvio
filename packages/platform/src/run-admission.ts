import { KeyedSerialQueue, Semaphore } from '@anvio/core';
import { RunDrain } from './run-drain.js';

/** Concurrent agent turns across all sessions in one process. */
export const DEFAULT_MAX_CONCURRENT_RUNS = 8;

export function resolveMaxConcurrentRuns(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.ANVIO_MAX_CONCURRENT_RUNS ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_CONCURRENT_RUNS;
}

/**
 * The one gate every agent turn passes through: one turn per session at a time
 * (audit CQ-007), a bounded number overall, and tracked for graceful shutdown
 * (R-01). Shared by the gateway worker and the A2A server, so a remote agent
 * cannot run past the cap or be cut off by a restart (R-08).
 */
export class RunAdmission {
  readonly drain = new RunDrain();
  private readonly queue = new KeyedSerialQueue();
  private readonly slots: Semaphore;

  constructor(maxConcurrentRuns = resolveMaxConcurrentRuns()) {
    this.slots = new Semaphore(maxConcurrentRuns);
  }

  /** True while a turn for this session is running or waiting. */
  isBusy(sessionId: string): boolean {
    return this.queue.isBusy(sessionId);
  }

  /**
   * Run `task` once the session is free and a slot is available. `onShutdown`
   * runs instead when shutdown refused the turn or reached it while queued.
   */
  async run(
    sessionId: string,
    task: () => Promise<void>,
    onShutdown: () => Promise<void> | void,
  ): Promise<void> {
    if (!this.drain.accepting) {
      await onShutdown();
      return;
    }
    // Tracked from acceptance, not from start: a turn waiting behind the
    // concurrency cap is exactly the one shutdown used to lose (R-01).
    await this.drain.track(sessionId, (markStarted) =>
      this.queue.run(sessionId, () =>
        this.slots.use(async () => {
          if (this.drain.closed) {
            // The drain deadline passed while this turn was still queued.
            await onShutdown();
            return;
          }
          markStarted();
          await task();
        }),
      ),
    );
  }
}
