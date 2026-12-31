import { describe, expect, it } from 'vitest';
import type { AgentDefinition, AgentRuntime, Session } from '@anvio/core';
import { createRuntimeFactory } from '@anvio/runtimes';
import { RuntimeRoutingAgentRuntime } from './runtime-routing-agent-runtime.js';

function mockAgent(runtime?: AgentDefinition['spec']['runtime']): AgentDefinition {
  return {
    apiVersion: 'anvio.io/v1',
    kind: 'Agent',
    metadata: { name: 'architect', version: '1.0.0' },
    spec: {
      description: 'architect',
      persona: 'default',
      skills: [],
      tools: [],
      model: { provider: 'anthropic', model: 'claude-3-5-sonnet-latest' },
      runtime,
    },
  };
}

function createMockLocalRuntime(): AgentRuntime {
  return {
    async run(session, _agent, input) {
      return {
        sessionId: session.id,
        content: `local: ${input.content}`,
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        status: 'completed',
      };
    },
    async *stream(session, _agent, input) {
      yield { type: 'chunk', delta: `local: ${input.content}` };
      yield { type: 'done', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    },
    async resume() {
      return {
        sessionId: 's',
        content: 'resumed',
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        status: 'completed',
      };
    },
  };
}

const session: Session = {
  id: 'sess-1',
  userId: 'user-1',
  agentId: 'architect',
  channel: 'cli',
  state: { status: 'idle', messages: [] },
  lastActiveAt: new Date(),
};

describe('RuntimeRoutingAgentRuntime', () => {
  it('selects claude-code runtime when OAuth is configured', () => {
    const local = createMockLocalRuntime();
    const factory = createRuntimeFactory({
      agentRuntime: local,
      options: {
        claudeCodeOAuthToken: 'sk-ant-oat01-test',
      },
    });
    const routing = new RuntimeRoutingAgentRuntime(local, factory, 'local');
    const agent = mockAgent({ provider: 'claude-code', fallback: 'local' });
    const provider = factory.resolveForAgent(agent, 'local');
    expect(provider.runtimeId).toBe('claude-code');
    expect(routing).toBeDefined();
  });

  it('falls back to local runtime when claude-code is not configured', async () => {
    const local = createMockLocalRuntime();
    const factory = createRuntimeFactory({ agentRuntime: local });
    const routing = new RuntimeRoutingAgentRuntime(local, factory, 'local');
    const agent = mockAgent({ provider: 'claude-code', fallback: 'local' });

    const result = await routing.run(session, agent, { content: 'Hello' });
    expect(result.content).toBe('local: Hello');
  });

  it('passes the persona prompt to vendor runtimes but not to local (#102)', async () => {
    const seen: Array<string | undefined> = [];
    const factory = {
      get: () => ({
        id: 'claude-code',
        isConfigured: () => true,
        async run(request: { systemPrompt?: string; session: Session }) {
          seen.push(request.systemPrompt);
          return {
            sessionId: request.session.id,
            content: 'ok',
            usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            status: 'completed',
          };
        },
      }),
    };
    const local = {
      ...createMockLocalRuntime(),
      buildSystemPrompt: async () => 'PERSONA PROMPT',
      stop: async () => {},
    };
    const runtime = new RuntimeRoutingAgentRuntime(local as never, factory as never);

    await runtime.run(session, mockAgent({ provider: 'claude-code', fallbacks: [] }), { content: 'hi' });
    await runtime.run(session, mockAgent({ provider: 'local', fallbacks: [] }), { content: 'hi' });

    expect(seen).toEqual(['PERSONA PROMPT', undefined]);
  });

  it('tells a vendor runtime what the human decided, which has no checkpoint to resume', async () => {
    const seen: string[] = [];
    const factory = {
      get: () => ({
        isConfigured: () => true,
        async *stream(request: { input: { content: string } }) {
          seen.push(request.input.content);
          yield { type: 'done' };
        },
      }),
    };
    const local = { ...createMockLocalRuntime(), buildSystemPrompt: async () => '' };
    const runtime = new RuntimeRoutingAgentRuntime(local as never, factory as never);
    for (const provider of ['claude-code', 'local'] as const) {
      for (const approved of [true, false]) {
        const input = { content: '', metadata: { resumeDecision: { requestId: 'r1', approved } } };
        const events = runtime.stream(session, mockAgent({ provider, fallbacks: [] }), input);
        for await (const event of events) expect(event.type).toBe('done');
      }
    }
    expect(seen).toEqual([
      expect.stringMatching(/granted .*r1/),
      expect.stringMatching(/denied .*r1/),
      '',
      '',
    ]);
  });
});
