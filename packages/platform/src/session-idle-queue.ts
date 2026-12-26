/** Quiet time after a session's last turn before session-end work runs. */
export const DEFAULT_LEARNING_IDLE_MS = 5 * 60_000;

/** `ANVIO_LEARNING_IDLE_MS`; `0` runs session-end work after every turn. */
export function resolveLearningIdleMs(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.ANVIO_LEARNING_IDLE_MS ?? '', 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_LEARNING_IDLE_MS;
}

/** For work that is due: lets the reply arrive first, and a quick follow-up go before it. */
export const LEARNING_DUE_DELAY_MS = 3_000;

type Work = () => Promise<void>;

/**
 * Runs per-session work once a session has gone quiet (issue #64). A turn is not
 * the end of a conversation; summarizing after each one repeated the same model
 * calls and stored partial facts.
 *
 * The delay starts at 0, meaning "run now": one-shot processes (`anvio run`) end
 * right after their turn. The gateway worker, which stays up, turns it on.
 */
export class SessionIdleQueue {
  private idleMs = 0;
  private readonly waiting = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; work: Work }
  >();
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly onError: (sessionId: string, error: unknown) => void,
    /** A session with a turn in progress is not quiet, however long the turn takes. */
    private readonly isBusy: (sessionId: string) => boolean = () => false,
  ) {}

  setIdleMs(ms: number): void {
    this.idleMs = ms;
  }

  /** Sessions whose work has not started. */
  get size(): number {
    return this.waiting.size;
  }

  /** Schedule `work`, replacing what this session had waiting. */
  async touch(
    sessionId: string,
    work: Work,
    options: { now?: boolean; due?: boolean } = {},
  ): Promise<void> {
    const previous = this.waiting.get(sessionId);
    if (previous) clearTimeout(previous.timer);
    this.waiting.delete(sessionId);
    if (options.now || this.idleMs === 0) {
      await work();
      return;
    }
    const delay = options.due ? Math.min(LEARNING_DUE_DELAY_MS, this.idleMs) : this.idleMs;
    this.schedule(sessionId, work, delay);
  }

  private schedule(sessionId: string, work: Work, delayMs: number): void {
    const timer = setTimeout(() => {
      if (this.isBusy(sessionId)) this.schedule(sessionId, work, delayMs);
      else void this.start(sessionId);
    }, delayMs);
    timer.unref?.();
    this.waiting.set(sessionId, { timer, work });
  }

  /** Start everything still waiting and wait for it, at most `timeoutMs`. */
  async flush(timeoutMs: number): Promise<{ finished: boolean }> {
    for (const sessionId of [...this.waiting.keys()]) void this.start(sessionId);
    if (this.running.size === 0) return { finished: true };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const finished = await Promise.race([
      Promise.all([...this.running]).then(() => true),
      deadline,
    ]);
    clearTimeout(timer);
    return { finished };
  }

  private start(sessionId: string): Promise<void> {
    const entry = this.waiting.get(sessionId);
    if (!entry) return Promise.resolve();
    clearTimeout(entry.timer);
    this.waiting.delete(sessionId);
    const job = entry.work().catch((error: unknown) => this.onError(sessionId, error));
    this.running.add(job);
    return job.finally(() => this.running.delete(job));
  }
}
