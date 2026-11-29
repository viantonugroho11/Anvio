import { describe, expect, it, vi } from 'vitest';
import { RunDrain, resolveDrainTimeoutMs, DEFAULT_SHUTDOWN_DRAIN_MS } from './run-drain.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('RunDrain', () => {
  it('drains immediately when nothing is tracked', async () => {
    const drain = new RunDrain();
    await expect(drain.drain(10, vi.fn())).resolves.toEqual({
      drained: true,
      aborted: [],
      notStarted: [],
    });
    expect(drain.accepting).toBe(false);
  });

  it('waits for running and queued turns that finish before the deadline', async () => {
    const drain = new RunDrain();
    const a = deferred();
    const b = deferred();
    void drain.track('s1', async (start) => {
      start();
      await a.promise;
    });
    void drain.track('s2', async () => b.promise); // queued, not started yet
    const abort = vi.fn();
    const result = drain.drain(1_000, abort);
    expect(drain.isDraining).toBe(true);
    a.resolve();
    b.resolve();
    await expect(result).resolves.toEqual({ drained: true, aborted: [], notStarted: [] });
    expect(abort).not.toHaveBeenCalled();
    expect(drain.pending).toBe(0);
  });

  it('aborts running turns and reports queued ones at the deadline', async () => {
    const drain = new RunDrain();
    void drain.track('running', async (start) => {
      start();
      await new Promise(() => {});
    });
    void drain.track('queued', async () => new Promise(() => {}));
    const abort = vi.fn();
    const result = await drain.drain(20, abort);
    expect(result).toEqual({ drained: false, aborted: ['running'], notStarted: ['queued'] });
    expect(abort).toHaveBeenCalledWith('running');
    expect(drain.closed).toBe(true);
  });

  it('a failing turn still counts as settled', async () => {
    const drain = new RunDrain();
    void drain
      .track('s', async () => {
        throw new Error('boom');
      })
      .catch(() => undefined);
    await expect(drain.drain(100, vi.fn())).resolves.toMatchObject({ drained: true });
  });
});

describe('resolveDrainTimeoutMs', () => {
  it('reads ANVIO_SHUTDOWN_DRAIN_MS and falls back on junk', () => {
    expect(resolveDrainTimeoutMs({ ANVIO_SHUTDOWN_DRAIN_MS: '2500' })).toBe(2500);
    expect(resolveDrainTimeoutMs({ ANVIO_SHUTDOWN_DRAIN_MS: 'x' })).toBe(DEFAULT_SHUTDOWN_DRAIN_MS);
    expect(resolveDrainTimeoutMs({})).toBe(DEFAULT_SHUTDOWN_DRAIN_MS);
  });
});
