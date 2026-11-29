import { afterEach, describe, expect, it } from 'vitest';
import type { BuiltinToolResult, ModelToolCall, RuntimeToolPort } from '@anvio/core';
import { batchToolCalls, executeToolRound, type ToolRoundResult } from './tool-round.js';

const call = (id: string, name: string): ModelToolCall => ({ id, name, arguments: {} });
const ro = (id: string) => call(id, `anvio_tools__file_read`);
const rw = (id: string) => call(id, `anvio_tools__file_write`);

async function run(port: RuntimeToolPort, calls: ModelToolCall[]): Promise<ToolRoundResult> {
  const gen = executeToolRound({
    toolPort: port,
    ctx: { sessionId: 's', agentId: 'a' },
    calls,
    format: 'native',
  });
  for (;;) {
    const next = await gen.next();
    if (next.done) return next.value;
  }
}

/** Records the peak number of calls in flight and the start order. */
function trackingPort(delayMs = 20, results: Record<string, Partial<BuiltinToolResult>> = {}) {
  let inFlight = 0;
  const stats = { peak: 0, started: [] as string[] };
  const port: RuntimeToolPort = {
    listTools: () => [],
    getToolInstructions: () => '',
    async call(c) {
      const id = String(c.arguments.id ?? c.name);
      stats.started.push(id);
      inFlight++;
      stats.peak = Math.max(stats.peak, inFlight);
      await new Promise((r) => setTimeout(r, delayMs));
      inFlight--;
      return { name: c.name, output: id, status: 'completed', ...results[id] };
    },
  };
  return { port, stats };
}

const withId = (c: ModelToolCall) => ({ ...c, arguments: { id: c.id } });

afterEach(() => {
  delete process.env.ANVIO_MAX_PARALLEL_TOOLS;
});

describe('batchToolCalls (T-029)', () => {
  it('groups consecutive read-only calls and isolates writes', () => {
    const batches = batchToolCalls(
      [ro('1'), ro('2'), rw('3'), ro('4'), call('5', 'anvio_mcp__x__y')],
      4,
    );
    expect(batches.map((b) => b.map((c) => c.id))).toEqual([['1', '2'], ['3'], ['4'], ['5']]);
  });

  it('caps a read-only batch at maxParallel', () => {
    const batches = batchToolCalls([ro('1'), ro('2'), ro('3')], 2);
    expect(batches.map((b) => b.length)).toEqual([2, 1]);
  });
});

describe('executeToolRound', () => {
  it('runs read-only calls concurrently and keeps result order', async () => {
    const { port, stats } = trackingPort();
    const result = await run(port, [ro('a'), ro('b'), ro('c')].map(withId));
    expect(stats.peak).toBe(3);
    expect(result.toolMessages.map((m) => m.toolCallId)).toEqual(['a', 'b', 'c']);
  });

  it('never overlaps a write with anything else', async () => {
    const { port, stats } = trackingPort();
    await run(port, [rw('w1'), rw('w2')].map(withId));
    expect(stats.peak).toBe(1);
    expect(stats.started).toEqual(['w1', 'w2']);
  });

  it('ANVIO_MAX_PARALLEL_TOOLS=1 restores sequential rounds', async () => {
    process.env.ANVIO_MAX_PARALLEL_TOOLS = '1';
    const { port, stats } = trackingPort();
    await run(port, [ro('a'), ro('b')].map(withId));
    expect(stats.peak).toBe(1);
  });

  it('stops at an approval and marks the rest as not executed', async () => {
    const { port, stats } = trackingPort(5, {
      w: { status: 'pending_approval', approvalRequestId: 'req-1' },
    });
    const result = await run(port, [ro('r'), rw('w'), rw('after')].map(withId));
    expect(result.pendingApproval?.requestId).toBe('req-1');
    expect(stats.started).toEqual(['r', 'w']);
    expect(result.toolMessages).toHaveLength(3);
    expect(String(result.toolMessages[2]!.content)).toMatch(/Not executed/);
  });
});
