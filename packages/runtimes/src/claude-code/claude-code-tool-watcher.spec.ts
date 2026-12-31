import { describe, expect, it, vi } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { ClaudeCodeRuntimeProvider } from './claude-code-runtime.js';

const request = {
  agent: { metadata: { name: 'a' }, spec: { model: { provider: 'anthropic', model: 'm' } } },
  session: { id: 's1', agentId: 'a', userId: 'u', channel: 'telegram', state: { messages: [] } },
  input: { content: 'hi' },
} as never;

const use = (id: string, name: string, input = {}, parent: string | null = null) => ({
  type: 'assistant',
  parent_tool_use_id: parent,
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const result = (id: string, content: unknown, isError = false, parent: string | null = null) => ({
  type: 'user',
  parent_tool_use_id: parent,
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
});
const end = { type: 'result', subtype: 'success', result: 'ok', session_id: 'v', usage: {} };

function setup(messages: object[], onToolCompleted = vi.fn()) {
  const runtime = new ClaudeCodeRuntimeProvider({
    oauthToken: 't',
    onToolCompleted,
    queryImpl: async function* () {
      yield* [...messages, end] as SDKMessage[];
    },
  });
  const stream = async () => {
    const events = [];
    for await (const event of runtime.stream(request)) events.push(event);
    return events;
  };
  return { runtime, stream, onToolCompleted };
}

describe('tools that Claude Code runs itself', () => {
  it('are reported with what was done and what came back', async () => {
    const { runtime, stream, onToolCompleted } = setup([
      use('1', 'Bash', { command: 'npm i sharp' }),
      result('1', [{ type: 'text', text: 'added 5 packages' }]),
    ]);
    await stream();
    expect(onToolCompleted).toHaveBeenCalledExactlyOnceWith(
      { sessionId: 's1', agentId: 'a', userId: 'u', channel: 'telegram' },
      { name: 'Bash', arguments: { command: 'npm i sharp' } },
      { name: 'Bash', status: 'completed', output: 'Run Bash: npm i sharp\nadded 5 packages' },
    );
    await runtime.run(request);
    expect(onToolCompleted).toHaveBeenCalledTimes(2);
  });

  it('leaves out failed calls, tool loading, sub-agent steps and what Anvio already counts', async () => {
    const { stream, onToolCompleted } = setup([
      use('1', 'Bash'),
      result('1', 'denied', true),
      use('2', 'ToolSearch'),
      result('2', 'loaded'),
      use('3', 'mcp__anvio__anvio_tools__web_search'),
      result('3', 'found'),
      use('4', 'Task'),
      use('5', 'Read', {}, '4'),
      result('5', 'text', false, '4'),
      result('4', 'report'),
    ]);
    await stream();
    expect(onToolCompleted.mock.calls.map(([, call]) => call.name)).toEqual(['Task']);
  });

  it('keep the turn going when the observer fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { stream } = setup(
      [use('1', 'Write'), result('1', 'ok')],
      vi.fn().mockRejectedValue(new Error('broke')),
    );
    expect((await stream()).at(-1)).toMatchObject({ type: 'done' });
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe('what Claude Code does right now', () => {
  it('follows its tools, sub-agents included, and goes back to thinking', async () => {
    const { stream } = setup([
      use('1', 'Task'),
      use('2', 'Read', { file_path: '/a/b.ts' }, '1'),
      result('2', 'text', false, '1'),
      result('1', 'report'),
      use('3', 'mcp__anvio__anvio_channel__reply', { text: 'hi' }),
    ]);
    const events = (await stream()).filter((e) => e.type === 'activity');
    expect(events.map((e) => e.activity)).toEqual([
      'working with another agent',
      'reading b.ts',
      'working with another agent',
      undefined,
    ]);
  });
});
