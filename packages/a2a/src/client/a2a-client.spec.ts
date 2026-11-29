import { describe, expect, it, vi } from 'vitest';
import { createA2AFetch } from './a2a-client.js';

function capture() {
  const calls: Array<{ headers: Headers; signal?: AbortSignal | null }> = [];
  const fetchImpl = vi.fn(async (_input: unknown, init?: RequestInit) => {
    calls.push({ headers: new Headers(init?.headers), signal: init?.signal });
    return new Response('{}');
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('createA2AFetch (T-048)', () => {
  it('sends X-API-Key and Bearer credentials', async () => {
    const { calls, fetchImpl } = capture();
    const f = createA2AFetch({ baseUrl: 'http://x', apiKey: 'k1', bearerToken: 't1', fetchImpl });
    await f('http://x/a2a', { headers: { 'Content-Type': 'application/json' } });
    expect(calls[0]!.headers.get('x-api-key')).toBe('k1');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer t1');
    expect(calls[0]!.headers.get('content-type')).toBe('application/json');
  });

  it('sends nothing extra when no credentials are configured', async () => {
    const { calls, fetchImpl } = capture();
    await createA2AFetch({ baseUrl: 'http://x', fetchImpl })('http://x/a2a');
    expect(calls[0]!.headers.has('x-api-key')).toBe(false);
    expect(calls[0]!.headers.has('authorization')).toBe(false);
  });

  it('aborts non-streaming requests after timeoutMs', async () => {
    const fetchImpl = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;
    const f = createA2AFetch({ baseUrl: 'http://x', timeoutMs: 20, fetchImpl });
    await expect(f('http://x/a2a')).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('does not put a timeout on SSE streams', async () => {
    const { calls, fetchImpl } = capture();
    const f = createA2AFetch({ baseUrl: 'http://x', timeoutMs: 20, fetchImpl });
    await f('http://x/a2a', { headers: { Accept: 'text/event-stream' } });
    expect(calls[0]!.signal ?? undefined).toBeUndefined();
  });
});
