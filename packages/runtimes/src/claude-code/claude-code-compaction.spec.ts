import { describe, expect, it, vi } from 'vitest';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { compactionConfigSchema, type RuntimeRequest } from '@anvio/core';
import { ClaudeCodeSessionCompactor, ContextGauge } from './claude-code-compaction.js';
import { ClaudeCodeRuntimeProvider } from './claude-code-runtime.js';

const compaction = compactionConfigSchema.parse({});

function turn(tokens: number, window = 200_000): SDKMessage[] {
  return [
    {
      type: 'assistant',
      parent_tool_use_id: null,
      message: {
        model: 'claude-haiku-4-5-20251001',
        content: [],
        usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10, output_tokens: 0 },
      },
    },
    {
      type: 'assistant',
      parent_tool_use_id: 'sub',
      message: { model: 'other', content: [], usage: { input_tokens: 1, output_tokens: 1 } },
    },
    {
      type: 'result',
      subtype: 'success',
      result: 'ok',
      session_id: 'sdk-1',
      usage: {},
      modelUsage: { 'claude-haiku-4-5': { contextWindow: window }, other: { contextWindow: 5 } },
    },
  ] as unknown as SDKMessage[];
}

function gauge(tokens: number): ContextGauge {
  const g = new ContextGauge();
  turn(tokens).forEach((m) => g.see(m));
  return g;
}

function request(channel = 'telegram'): RuntimeRequest {
  return {
    session: {
      id: 's1',
      userId: 'u1',
      agentId: 'a1',
      channel,
      state: { status: 'idle', messages: [] },
      lastActiveAt: new Date(),
    },
    agent: {
      metadata: { name: 'a1' },
      spec: { skills: [], model: { provider: 'anthropic', model: 'm' } },
    },
    input: { content: 'hi' },
  } as unknown as RuntimeRequest;
}

const boundary = { type: 'system', subtype: 'compact_boundary' } as unknown as SDKMessage;

describe('Claude Code session compaction', () => {
  it('measures the main chat, with cached tokens and without subagents', () => {
    expect(gauge(150_000)).toMatchObject({ tokens: 150_000, window: 200_000 });
  });

  it('compacts the same session after a long turn, and the next turn waits for it', async () => {
    const calls: Array<{ prompt: string; options?: Options }> = [];
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const provider = new ClaudeCodeRuntimeProvider({
      oauthToken: 't',
      compaction,
      queryImpl: async function* (params) {
        calls.push(params);
        if (params.prompt.startsWith('/compact')) {
          await gate;
          yield boundary;
          return;
        }
        yield* turn(calls.length === 1 ? 150_000 : 20_000);
      },
    });
    for await (const event of provider.stream(request())) expect(event.type).not.toBe('error');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.prompt).toMatch(/^\/compact /);
    expect(calls[1]!.options?.resume).toBe('sdk-1');

    const second = provider.run(request());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toHaveLength(2);
    finish();
    await second;
    expect(calls).toHaveLength(3);
  });

  it('does nothing for a short chat or a CLI run', async () => {
    const prompts: string[] = [];
    let tokens = 50_000;
    const provider = new ClaudeCodeRuntimeProvider({
      oauthToken: 't',
      compaction,
      queryImpl: async function* ({ prompt }) {
        prompts.push(prompt);
        yield* turn(tokens);
      },
    });
    await provider.run(request());
    tokens = 190_000;
    await provider.run(request('cli'));
    expect(prompts).toEqual(['hi', 'hi']);
  });

  it('cancels a slow compaction when a new message has waited long enough', async () => {
    let signal: AbortSignal | undefined;
    const compactor = new ClaudeCodeSessionCompactor(
      compaction,
      async function* ({ options }) {
        signal = options!.abortController!.signal;
        await new Promise((_, reject) =>
          signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        );
        yield boundary;
      },
      10,
    );
    compactor.startIfNeeded('s1', gauge(150_000), {});
    await compactor.settle('s1');
    expect(signal?.aborted).toBe(true);
  });

  it('lets the compaction finish when the chat is nearly full', async () => {
    let aborted = false;
    const compactor = new ClaudeCodeSessionCompactor(
      compaction,
      async function* ({ options }) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        aborted = options!.abortController!.signal.aborted;
        yield boundary;
      },
      10,
    );
    compactor.startIfNeeded('s1', gauge(190_000), {});
    await compactor.settle('s1');
    expect(aborted).toBe(false);
  });

  it('waits before trying again after a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const query = vi.fn(async function* (): AsyncGenerator<SDKMessage> {});
    const compactor = new ClaudeCodeSessionCompactor(compaction, query);
    compactor.startIfNeeded('s1', gauge(150_000), {});
    await compactor.settle('s1');
    compactor.startIfNeeded('s1', gauge(150_000), {});
    expect(query).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
