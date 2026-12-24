import { describe, expect, it } from 'vitest';
import { ToolUseBuffer } from './tool-use-buffer.js';

describe('ToolUseBuffer (ADR-0041)', () => {
  it('adds new calls to the saved count once', () => {
    const buffer = new ToolUseBuffer();
    buffer.record('s1', 'fetch', 'a');
    buffer.record('s1', 'fetch', 'b');
    expect(buffer.settleCount('s1', 7)).toBe(9);
    expect(buffer.settleCount('s1', 9)).toBe(9);
    expect(buffer.settleCount('other', 3)).toBe(3);
  });

  it('restarts the count when the agent writes a skill itself', () => {
    const buffer = new ToolUseBuffer();
    buffer.record('s1', 'fetch', 'a');
    buffer.restart('s1');
    buffer.record('s1', 'fetch', 'b');
    expect(buffer.settleCount('s1', 9)).toBe(1);
    expect(buffer.outcomes('s1').map((o) => o.outcome)).toEqual(['b']);
  });

  it('is bounded per session, per outcome and in sessions', () => {
    const buffer = new ToolUseBuffer({ maxOutcomes: 2, maxChars: 3, maxSessions: 2 });
    for (const o of ['one1', 'two2', 'three']) buffer.record('s1', 't', o);
    expect(buffer.outcomes('s1').map((o) => o.outcome)).toEqual(['two', 'thr']);
    buffer.record('s2', 't', 'x');
    buffer.record('s3', 't', 'x');
    expect(buffer.outcomes('s1')).toEqual([]);
    buffer.clearOutcomes('s2');
    expect(buffer.outcomes('s2')).toEqual([]);
  });
});
