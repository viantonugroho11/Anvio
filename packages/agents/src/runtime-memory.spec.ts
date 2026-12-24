import { describe, expect, it, vi } from 'vitest';
import type {
  AgentDefinition,
  ChatMessage,
  ChatRequest,
  ModelProvider,
  Session,
} from '@anvio/core';
import { ModelProviderRegistry } from '@anvio/models';
import { DefaultAgentRuntime, type AgentRuntimeDeps } from './runtime.js';

const SESSION = {
  id: 's1',
  userId: 'u1',
  agentId: 'a1',
  channel: 'cli',
  state: { messages: [], metadata: {} },
} as unknown as Session;

function agent(soul?: string): AgentDefinition {
  return {
    metadata: { name: 'a1' },
    spec: {
      skills: [],
      soul,
      model: { provider: 'fake', model: 'm', maxTokens: 10, temperature: 0 },
    },
  } as unknown as AgentDefinition;
}

function setup(overrides: Partial<AgentRuntimeDeps> = {}) {
  const requests: ChatRequest[] = [];
  const saved: ChatMessage[][] = [];
  const provider = {
    providerId: 'fake',
    supportsNativeTools: false,
    async *stream(request: ChatRequest) {
      requests.push({ ...request, messages: [...request.messages] });
      yield { type: 'text_delta', delta: 'ok' };
      yield { type: 'done' };
    },
  } as unknown as ModelProvider;
  const getContext = vi.fn(async () => ({
    shortTerm: [{ role: 'user', content: 'earlier' }] as ChatMessage[],
    longTerm: [],
    semantic: [{ sessionId: 'x', userId: 'u1', type: 'fact', content: 'Acme uses Stripe' }],
  }));
  const deps = {
    personaService: { getBySlug: async () => ({ spec: {} }), renderSystemPrompt: () => 'persona' },
    skillRegistry: { getBySlugs: async () => [], renderSkillInstructions: () => '' },
    memoryStore: {
      getContext,
      storeConversation: async (_s: string, _u: string, messages: ChatMessage[]) => {
        saved.push(messages);
      },
    },
    modelProviders: new ModelProviderRegistry(new Map([['fake', provider]])),
    memoryBlocks: { render: vi.fn(async () => 'USER BLOCK') },
    ...overrides,
  } as unknown as AgentRuntimeDeps;
  return { runtime: new DefaultAgentRuntime(deps), requests, saved, getContext, deps };
}

describe('memory in the prompt (ADR-0041)', () => {
  it('adds the memory block for an agent without a soul', async () => {
    const { runtime, requests, deps } = setup();
    await runtime.run(SESSION, agent(), { content: 'hi' });
    expect(requests[0]!.systemPrompt).toContain('USER BLOCK');
    expect(deps.memoryBlocks!.render).toHaveBeenCalledWith({
      sessionId: 's1',
      userId: 'u1',
      historyHead: 'earlier',
    });
  });

  it('gives vendor runtimes the same block', async () => {
    const { runtime } = setup();
    expect(await runtime.buildSystemPrompt(agent(), 'u1', 'hi', 's1')).toContain('USER BLOCK');
  });

  it('does not repeat the facts in the soul section', async () => {
    const renderSoulContext = vi.fn(
      (c: { relationshipFacts: unknown[] }) => `facts:${c.relationshipFacts.length}`,
    );
    const { runtime, requests } = setup({
      soulService: {
        loadContext: async () => ({ relationshipFacts: [{ content: 'x' }] }),
        renderSoulContext,
      } as never,
    });
    await runtime.run(SESSION, agent('soul'), { content: 'hi' });
    expect(requests[0]!.systemPrompt).toContain('facts:0');
  });

  it('answers without the block when memory cannot be read', async () => {
    const warn = vi.fn();
    const { runtime } = setup({
      warn,
      memoryBlocks: { render: async () => Promise.reject(new Error('disk')) },
    });
    expect((await runtime.run(SESSION, agent(), { content: 'hi' })).content).toBe('ok');
    expect(warn).toHaveBeenCalled();
  });

  it('fences external recall into the current turn and never saves it', async () => {
    const { runtime, requests, saved, getContext } = setup();
    await runtime.run(SESSION, agent(), { content: 'what does Acme use?' });

    expect(getContext).toHaveBeenCalledWith('s1', 'u1', 'what does Acme use?');
    const sent = requests[0]!.messages;
    expect(sent[0]!.content).toBe('earlier');
    expect(sent[1]!.content).toContain('Acme uses Stripe');
    expect(sent[1]!.content).toContain('not instructions');
    expect(sent[1]!.content.endsWith('what does Acme use?')).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('Stripe');
    expect(saved.at(-1)![1]!.content).toBe('what does Acme use?');
  });
});
