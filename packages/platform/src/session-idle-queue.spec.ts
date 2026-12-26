import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LEARNING_IDLE_MS,
  LEARNING_DUE_DELAY_MS,
  resolveLearningIdleMs,
  SessionIdleQueue,
} from './session-idle-queue.js';

describe('SessionIdleQueue (issue #64)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('runs at once until an idle delay is set', async () => {
    const work = vi.fn(async () => {});
    await new SessionIdleQueue(() => {}).touch('s1', work);
    expect(work).toHaveBeenCalledOnce();
  });

  it('runs once per quiet period, however many turns came before it', async () => {
    const queue = new SessionIdleQueue(() => {});
    queue.setIdleMs(1000);
    const work = vi.fn(async () => {});
    for (let turn = 0; turn < 10; turn++) {
      await queue.touch('s1', work);
      await vi.advanceTimersByTimeAsync(900);
    }
    expect(work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(work).toHaveBeenCalledOnce();
    expect(queue.size).toBe(0);
  });

  it('waits while a turn is in progress, however long that takes', async () => {
    let busy = true;
    const queue = new SessionIdleQueue(
      () => {},
      () => busy,
    );
    queue.setIdleMs(1000);
    const work = vi.fn(async () => {});
    await queue.touch('s1', work);
    await vi.advanceTimersByTimeAsync(3500);
    expect(work).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(work).toHaveBeenCalledOnce();
  });

  it('starts due work soon after the turn, but not during the next one', async () => {
    let busy = true;
    const queue = new SessionIdleQueue(
      () => {},
      () => busy,
    );
    queue.setIdleMs(60_000);
    const work = vi.fn(async () => {});
    await queue.touch('s1', work, { due: true });
    await vi.advanceTimersByTimeAsync(LEARNING_DUE_DELAY_MS);
    expect(work).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(LEARNING_DUE_DELAY_MS);
    expect(work).toHaveBeenCalledOnce();
  });

  it('`now` replaces the waiting work instead of adding to it', async () => {
    const queue = new SessionIdleQueue(() => {});
    queue.setIdleMs(1000);
    const work = vi.fn(async () => {});
    await queue.touch('s1', work);
    await queue.touch('s1', work, { now: true });
    await vi.advanceTimersByTimeAsync(5000);
    expect(work).toHaveBeenCalledOnce();
  });

  it('flush runs what is waiting, reports failures, and gives up at the deadline', async () => {
    const onError = vi.fn();
    const queue = new SessionIdleQueue(onError);
    queue.setIdleMs(60_000);
    const ok = vi.fn(async () => {});
    await queue.touch('ok', ok);
    await queue.touch('bad', async () => Promise.reject(new Error('model down')));
    expect(await queue.flush(100)).toEqual({ finished: true });
    expect(ok).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('bad', expect.any(Error));

    await queue.touch('hung', () => new Promise(() => {}));
    const flushed = queue.flush(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await flushed).toEqual({ finished: false });
  });

  it('reads the delay from the environment', () => {
    expect(resolveLearningIdleMs({})).toBe(DEFAULT_LEARNING_IDLE_MS);
    expect(resolveLearningIdleMs({ ANVIO_LEARNING_IDLE_MS: '0' })).toBe(0);
    expect(resolveLearningIdleMs({ ANVIO_LEARNING_IDLE_MS: 'soon' })).toBe(
      DEFAULT_LEARNING_IDLE_MS,
    );
  });
});
