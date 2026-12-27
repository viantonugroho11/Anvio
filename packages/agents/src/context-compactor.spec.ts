import { describe, expect, it, vi } from 'vitest';
import {
  compactedMessageCount,
  compactionConfigSchema,
  isCompactionSummary,
  type AgentDefinition,
  type ChatMessage,
  type ChatRequest,
  type ModelProvider,
  type Session,
} from '@anvio/core';
import { ModelProviderRegistry } from '@anvio/models';
import {
  ContextCompactor,
  isContextOverflowError,
  type CompactionTarget,
} from './context-compactor.js';
import { DefaultAgentRuntime, type AgentRuntimeDeps } from './runtime.js';

const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
// 20K window: compacts at 15K tokens, keeps a tail of 4K.
const config = (over = {}) =>
  compactionConfigSchema.parse({ defaultContextWindow: 20_000, ...over });

/** `turns` exchanges of about 1000 tokens each. */
function chat(turns: number): ChatMessage[] {
  return Array.from({ length: turns }, (_, i): ChatMessage[] => [
    { role: 'user', content: `question ${i} ${'q'.repeat(2000)}` },
    { role: 'assistant', content: `answer ${i} ${'a'.repeat(2000)}` },
  ]).flat();
}

function setup(over = {}, reply: () => Promise<string> = async () => '## Goal\nship it') {
  const calls: ChatRequest[] = [];
  const provider = {
    providerId: 'fake',
    chat: async (request: ChatRequest) => {
      calls.push(request);
      return {
        content: await reply(),
        usage: { ...usage, inputTokens: 7 },
        model: 'm',
        finishReason: 'stop',
      };
    },
  } as unknown as ModelProvider;
  const warn = vi.fn();
  const target: CompactionTarget = { sessionId: 's1', provider, model: 'm', systemPrompt: 'p' };
  return { compactor: new ContextCompactor(config(over), warn), target, calls, warn };
}

describe('ContextCompactor', () => {
  it('leaves a short chat alone and flags a long one', () => {
    const { compactor, target } = setup();
    expect(compactor.needsCompaction(target, chat(10))).toBe(false);
    expect(compactor.needsCompaction(target, chat(16))).toBe(true);
    expect(setup({ enabled: false }).compactor.needsCompaction(target, chat(50))).toBe(false);
  });

  it('corrects its estimate with what the provider counted', () => {
    const { compactor, target } = setup();
    compactor.observe(target, chat(10), 20_000);
    expect(compactor.needsCompaction(target, chat(10))).toBe(true);
  });

  it('summarizes old messages and keeps the latest unchanged', async () => {
    const { compactor, target } = setup();
    const messages = chat(16);
    const result = (await compactor.compact(target, messages, messages.length))!;
    const kept = result.messages.slice(1);
    expect(isCompactionSummary(result.messages[0])).toBe(true);
    expect(result.messages[0]!.content).toContain('ship it');
    expect(kept).toEqual(messages.slice(-kept.length));
    expect(kept.length).toBeGreaterThan(3);
    expect(kept.length).toBeLessThan(10);
    expect(compactedMessageCount(result.messages)).toBe(messages.length - kept.length);
    expect(result.removed).toBe(messages.length - result.messages.length);
    expect(result.usage.inputTokens).toBe(7);
  });

  it('updates the previous summary instead of summarizing it again', async () => {
    const { compactor, target, calls } = setup();
    const first = (await compactor.compact(target, chat(16), 32))!;
    const longer = [...first.messages, ...chat(14)];
    const second = (await compactor.compact(target, longer, longer.length))!;
    const prompt = calls[1]!.messages[0]!.content;
    expect(prompt).toContain('<previous_summary>\n## Goal\nship it\n</previous_summary>');
    expect(second.messages.filter(isCompactionSummary)).toHaveLength(1);
    expect(compactedMessageCount(second.messages) + second.messages.length - 1).toBe(32 + 28);
  });

  it('keeps tool calls and results together and shortens old results', async () => {
    const { compactor, target, calls } = setup();
    const messages: ChatMessage[] = [
      { role: 'user', content: 'old' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'read', arguments: {} }] },
      { role: 'tool', name: 'read', toolCallId: 'a', content: 'x'.repeat(40_000) },
      { role: 'assistant', content: 'done' },
      { role: 'user', content: 'now' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'b', name: 'read', arguments: {} }] },
      { role: 'tool', name: 'read', toolCallId: 'b', content: 'y'.repeat(30_000) },
    ];
    const result = (await compactor.compact(target, messages, 4))!;
    expect(result.messages.slice(1)).toEqual(messages.slice(4));
    expect(calls[0]!.messages[0]!.content.length).toBeLessThan(3_000);
  });

  it('does not summarize every turn when little history can be freed', async () => {
    const { compactor, target, calls } = setup();
    const big = { ...target, systemPrompt: 'p'.repeat(70_000) };
    expect(compactor.needsCompaction(big, chat(2))).toBe(true);
    expect(await compactor.compact(big, chat(2), 4)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it('uses the summary prepared after the previous reply', async () => {
    const { compactor, target, calls } = setup();
    const messages = chat(14);
    compactor.prepare(target, messages);
    compactor.prepare(target, messages);
    const next: ChatMessage[] = [...messages, ...chat(2), { role: 'user', content: 'new' }];
    const result = (await compactor.compact(target, next, next.length - 1))!;
    expect(calls).toHaveLength(1);
    expect(result.usage.inputTokens).toBe(0);
    expect(result.messages.at(-1)!.content).toBe('new');
  });

  it('discards a prepared summary when the history changed', async () => {
    const { compactor, target, calls } = setup();
    compactor.prepare(target, chat(14));
    const changed = [{ role: 'user', content: 'edited' } as ChatMessage, ...chat(16)];
    expect(await compactor.compact(target, changed, changed.length)).toBeDefined();
    expect(calls).toHaveLength(2);
  });

  it('keeps the history when the summary fails and there is room left', async () => {
    const { compactor, target, calls, warn } = setup({}, () => Promise.reject(new Error('down')));
    expect(await compactor.compact(target, chat(16), 32)).toBeUndefined();
    expect(await compactor.compact(target, chat(16), 32)).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('falls back to excerpts when the summary fails and the chat no longer fits', async () => {
    const { compactor, target } = setup({}, () => Promise.reject(new Error('down')));
    const result = (await compactor.compact(target, chat(16), 32, { force: true }))!;
    expect(result.messages[0]!.content).toContain('- user: question 1');
  });

  it('recognizes how providers say that a prompt is too long', () => {
    expect(
      isContextOverflowError(new Error('prompt is too long: 210000 tokens > 200000 maximum')),
    ).toBe(true);
    expect(
      isContextOverflowError(new Error("This model's maximum context length is 128000 tokens")),
    ).toBe(true);
    expect(isContextOverflowError(new Error('rate limit reached: too many requests'))).toBe(false);
  });
});

describe('compaction in a turn', () => {
  const session = {
    id: 's1',
    userId: 'u1',
    agentId: 'a1',
    channel: 'telegram',
    state: { messages: [], metadata: {} },
  } as unknown as Session;
  const agent = {
    metadata: { name: 'a1' },
    spec: { skills: [], model: { provider: 'fake', model: 'm', maxTokens: 10, temperature: 0 } },
  } as unknown as AgentDefinition;

  function runtime(history: ChatMessage[], overflowOnce = false) {
    const sent: ChatMessage[][] = [];
    const saved: ChatMessage[][] = [];
    let overflow = overflowOnce;
    const provider = {
      providerId: 'fake',
      chat: async () => ({ content: 'SUMMARY', usage, model: 'm', finishReason: 'stop' }),
      async *stream(request: ChatRequest) {
        sent.push([...request.messages]);
        if (overflow) {
          overflow = false;
          throw new Error('prompt is too long');
        }
        yield { type: 'text_delta', delta: 'ok' };
        yield { type: 'done' };
      },
    } as unknown as ModelProvider;
    const deps = {
      personaService: {
        getBySlug: async () => ({ spec: {} }),
        renderSystemPrompt: () => 'persona',
      },
      skillRegistry: { getBySlugs: async () => [], renderSkillInstructions: () => '' },
      memoryStore: {
        getContext: async () => ({
          shortTerm: history,
          longTerm: [],
          semantic: [{ sessionId: 'x', userId: 'u1', type: 'fact', content: 'RECALLED' }],
        }),
        storeConversation: async (_s: string, _u: string, m: ChatMessage[]) => void saved.push(m),
      },
      modelProviders: new ModelProviderRegistry(new Map([['fake', provider]])),
      compaction: config(),
    } as unknown as AgentRuntimeDeps;
    return { runtime: new DefaultAgentRuntime(deps), sent, saved };
  }

  it('sends and stores the compacted history, with recall still on the new message', async () => {
    const t = runtime(chat(16));
    expect((await t.runtime.run(session, agent, { content: 'new' })).content).toBe('ok');
    const request = t.sent[0]!;
    expect(request[0]!.content).toContain('SUMMARY');
    expect(request.length).toBeLessThan(12);
    expect(request.at(-1)!.content).toMatch(/RECALLED[\s\S]*new$/);
    expect(request.filter((m) => m.content.includes('RECALLED'))).toHaveLength(1);
    expect(isCompactionSummary(t.saved[0]![0])).toBe(true);
    expect(t.saved[0]!.at(-2)!.content).toBe('new');
  });

  it('compacts and retries once when the provider says the prompt is too long', async () => {
    const t = runtime(chat(6), true);
    expect((await t.runtime.run(session, agent, { content: 'new' })).content).toBe('ok');
    expect(t.sent).toHaveLength(2);
    expect(isCompactionSummary(t.sent[1]![0])).toBe(true);
  });
});
