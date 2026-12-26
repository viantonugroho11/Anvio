import { describe, expect, it, vi } from 'vitest';
import type { AgentDefinition, StoredSession } from '@anvio/core';
import { ToolUseBuffer } from '@anvio/learning';
import { createRunCompletedHandler, type RunCompletedHandlerDeps } from './run-completed.js';

function deps(overrides: Partial<RunCompletedHandlerDeps> = {}) {
  const stored = {
    id: 's1',
    agentName: 'architect',
    userId: 'u1',
    channel: 'slack',
    messages: [],
  } as unknown as StoredSession;
  const record = vi.fn(async () => {});
  const sendMessage = vi.fn(async () => {});
  const onSessionCompleted = vi.fn(async () => ({ memoryNudge: { factsStored: 0, facts: [] } }));
  const base: RunCompletedHandlerDeps = {
    sessions: { get: async () => stored },
    loadAgent: async () =>
      ({ spec: { model: { provider: 'openai', model: 'gpt-x' } } }) as unknown as AgentDefinition,
    tokenUsageAudit: { record },
    resolveLearningSoul: async () => undefined,
    learningEngine: { onSessionCompleted } as never,
    sendMessage,
    fallbackProviderId: 'anthropic',
    warn: () => {},
    ...overrides,
  };
  return { base, record, sendMessage, onSessionCompleted };
}

const usage = { inputTokens: 3, outputTokens: 4, totalTokens: 7 };

describe('createRunCompletedHandler', () => {
  it('records the provider that actually served the run', async () => {
    const { base, record } = deps();
    await createRunCompletedHandler(base)({
      data: { sessionId: 's1', usage, provider: 'gemini', model: 'g-1' },
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'gemini', model: 'g-1' }),
    );
  });

  it("falls back to the agent's configured provider, not the platform default (CQ-019)", async () => {
    const { base, record } = deps();
    await createRunCompletedHandler(base)({ data: { sessionId: 's1', usage } });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'openai', model: 'gpt-x' }),
    );
  });

  it('uses the platform default only when the agent cannot be loaded', async () => {
    const { base, record } = deps({ loadAgent: async () => Promise.reject(new Error('gone')) });
    await createRunCompletedHandler(base)({ data: { sessionId: 's1', usage } });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ provider: 'anthropic' }));
  });

  it('skips accounting for zero-token runs but still runs the learning loop', async () => {
    const { base, record, onSessionCompleted } = deps();
    await createRunCompletedHandler(base)({
      data: { sessionId: 's1', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } },
    });
    expect(record).not.toHaveBeenCalled();
    expect(onSessionCompleted).toHaveBeenCalled();
  });

  it('announces a skill draft in chat channels and survives a delivery failure', async () => {
    const onSessionCompleted = vi.fn(async () => ({
      memoryNudge: { factsStored: 0, facts: [] },
      skillDraft: { slug: 'triage-abc' },
    }));
    const sendMessage = vi.fn(async () => {
      throw new Error('slack down');
    });
    const { base } = deps({ learningEngine: { onSessionCompleted } as never, sendMessage });
    await expect(
      createRunCompletedHandler(base)({ data: { sessionId: 's1' } }),
    ).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(
      'slack',
      's1',
      expect.objectContaining({
        actions: expect.arrayContaining([
          { label: '✅ Save', command: '/promote triage-abc', once: true },
        ]),
      }),
    );
  });

  it('waits for the session to go quiet, except after an explicit /capture (issue #64)', async () => {
    const touch = vi.fn(async () => {});
    const { base, record, onSessionCompleted } = deps({ learningQueue: { touch } });
    await createRunCompletedHandler(base)({ data: { sessionId: 's1', usage } });
    expect(record).toHaveBeenCalledOnce();
    expect(onSessionCompleted).not.toHaveBeenCalled();
    expect(touch).toHaveBeenCalledWith('s1', expect.any(Function), { now: false, due: false });

    const captured = { ...(await base.sessions.get('s1'))! };
    captured.messages = [
      { role: 'user', content: 'keep this /capture' },
      { role: 'assistant', content: 'ok' },
    ];
    await createRunCompletedHandler({ ...base, sessions: { get: async () => captured } })({
      data: { sessionId: 's1' },
    });
    expect(touch).toHaveBeenLastCalledWith('s1', expect.any(Function), { now: true, due: false });
  });

  it.each([
    ['the tool count is reached', 3, 2, undefined, true],
    ['the tool count is not reached', 2, 2, undefined, false],
    ['the turn count is reached', 0, 9, 'manual', true],
    ['the soul never reviews by tool count', 50, 2, 'manual', false],
  ])('a review is due when %s: %s calls, %s turns', async (_case, calls, turns, mode, due) => {
    const touch = vi.fn(async () => {});
    const buffer = new ToolUseBuffer();
    for (let n = 0; n < calls; n++) buffer.record('s1', 'Bash', 'ok');
    const { base } = deps({ learningQueue: { touch } });
    const stored = { ...(await base.sessions.get('s1'))! };
    stored.metadata = { memoryReviewTurnCount: turns };
    const save = (key: string) => async (_id: string, count: number) => {
      stored.metadata = { ...stored.metadata, [key]: count };
    };
    await createRunCompletedHandler({
      ...base,
      sessions: { get: async () => ({ ...stored }) },
      resolveLearningSoul: async () =>
        mode ? ({ spec: { evolution: { captureOn: mode } } } as never) : undefined,
      toolReview: { buffer, interval: 3, saveCount: save('skillReviewToolCount') },
      memoryReview: { interval: 10, saveCount: save('memoryReviewTurnCount') },
    })({ data: { sessionId: 's1' } });
    expect(touch).toHaveBeenCalledWith('s1', expect.any(Function), { now: false, due });
  });

  it('ignores events for unknown sessions', async () => {
    const { base, onSessionCompleted } = deps({ sessions: { get: async () => null } });
    await createRunCompletedHandler(base)({ data: { sessionId: 'nope' } });
    expect(onSessionCompleted).not.toHaveBeenCalled();
  });

  describe('skill review counter (ADR-0041)', () => {
    function counted(saved: number, calls: number, skillReviewed: boolean) {
      const buffer = new ToolUseBuffer();
      for (let i = 0; i < calls; i++) buffer.record('s1', 'fetch', `outcome ${i}`);
      const stored = {
        id: 's1',
        agentName: 'architect',
        userId: 'u1',
        channel: 'slack',
        messages: [],
        metadata: { skillReviewToolCount: saved },
      } as unknown as StoredSession;
      const saveCount = vi.fn(async (_id: string, count: number) => {
        stored.metadata = { ...stored.metadata, skillReviewToolCount: count };
      });
      const onSessionCompleted = vi.fn(async () => ({
        memoryNudge: { factsStored: 0, facts: [] },
        skillReviewed,
      }));
      const { base } = deps({
        sessions: { get: async () => stored },
        learningEngine: { onSessionCompleted } as never,
        toolReview: { buffer, interval: 10, saveCount },
      });
      return { base, buffer, saveCount, onSessionCompleted };
    }

    it('counts across runs and reviews at the interval, then restarts', async () => {
      const { base, buffer, saveCount, onSessionCompleted } = counted(7, 3, true);
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({
          skillReviewDue: true,
          toolOutcomes: expect.arrayContaining([{ toolName: 'fetch', outcome: 'outcome 0' }]),
        }),
      );
      expect(saveCount.mock.calls.map((c) => c[1])).toEqual([10, 0]);
      expect(buffer.outcomes('s1')).toEqual([]);
    });

    it('saves the count and keeps the buffer below the interval', async () => {
      const { base, buffer, saveCount, onSessionCompleted } = counted(0, 3, false);
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ skillReviewDue: false }),
      );
      expect(saveCount.mock.calls.map((c) => c[1])).toEqual([3]);
      expect(buffer.outcomes('s1')).toHaveLength(3);
    });

    it('interval 0 turns the review off', async () => {
      const { base, onSessionCompleted } = counted(50, 3, false);
      base.toolReview!.interval = 0;
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ skillReviewDue: false }),
      );
    });
  });

  describe('memory review counter (ADR-0041)', () => {
    function counted(saved: number, memoryReviewed: boolean, channel = 'slack') {
      const stored = {
        id: 's1',
        agentName: 'architect',
        userId: 'u1',
        channel,
        messages: [],
        metadata: { memoryReviewTurnCount: saved },
      } as unknown as StoredSession;
      const saveCount = vi.fn(async (_id: string, count: number) => {
        stored.metadata = { ...stored.metadata, memoryReviewTurnCount: count };
      });
      const onSessionCompleted = vi.fn(async () => ({
        memoryNudge: { factsStored: 0, facts: [] },
        memoryReviewed,
      }));
      const { base } = deps({
        sessions: { get: async () => stored },
        learningEngine: { onSessionCompleted } as never,
        memoryReview: { interval: 10, saveCount, skipChannels: new Set(['automation']) },
      });
      return { base, stored, saveCount, onSessionCompleted };
    }
    const saved = (fn: { mock: { calls: Array<[string, number]> } }) =>
      fn.mock.calls.map((c) => c[1]);

    it('counts turns, reviews at the interval, then restarts', async () => {
      const { base, saveCount, onSessionCompleted } = counted(9, true);
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ memoryReview: { turns: 10, due: true } }),
      );
      expect(saved(saveCount)).toEqual([10, 0]);
    });

    it('keeps turns that arrived while the review ran', async () => {
      const { base, stored, saveCount, onSessionCompleted } = counted(9, true);
      onSessionCompleted.mockImplementation(async () => {
        stored.metadata = { memoryReviewTurnCount: 12 };
        return { memoryNudge: { factsStored: 0, facts: [] }, memoryReviewed: true };
      });
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(saved(saveCount)).toEqual([10, 2]);
    });

    it('keeps the count when no review ran', async () => {
      const { base, saveCount, onSessionCompleted } = counted(2, false);
      await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
      expect(onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ memoryReview: { turns: 3, due: false } }),
      );
      expect(saved(saveCount)).toEqual([3]);
    });

    it('does not count scheduled runs, and interval 0 turns the review off', async () => {
      const scheduled = counted(0, false, 'automation');
      await createRunCompletedHandler(scheduled.base)({ data: { sessionId: 's1' } });
      expect(scheduled.saveCount).not.toHaveBeenCalled();
      expect(scheduled.onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ memoryReview: { turns: 0, due: false } }),
      );

      const off = counted(50, false);
      off.base.memoryReview!.interval = 0;
      await createRunCompletedHandler(off.base)({ data: { sessionId: 's1' } });
      expect(off.saveCount).not.toHaveBeenCalled();
      expect(off.onSessionCompleted).toHaveBeenCalledWith(
        expect.objectContaining({ memoryReview: undefined }),
      );
    });
  });

  it('passes on the skills the session used, and shows a proposed change', async () => {
    const onSessionCompleted = vi.fn(async () => ({
      memoryNudge: { factsStored: 0, facts: [] },
      skillDraft: { slug: 'patch-deploy-1', path: '/x', patches: 'deploy', diff: '+ Tag it.' },
    }));
    const { base, sendMessage } = deps({
      learningEngine: { onSessionCompleted } as never,
      activeSkills: (id) => (id === 's1' ? ['deploy'] : []),
    });
    await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
    expect(onSessionCompleted).toHaveBeenCalledWith(
      expect.objectContaining({ activeSkills: ['deploy'] }),
    );
    expect(sendMessage).toHaveBeenCalledWith(
      'slack',
      's1',
      expect.objectContaining({
        content: expect.stringMatching(/skill change.*deploy[^]*\+ Tag it\./i),
        actions: expect.arrayContaining([
          { label: '✅ Save', command: '/promote patch-deploy-1', once: true },
        ]),
      }),
    );
  });

  it('tells the user why a draft was not published', async () => {
    const { base, sendMessage } = deps({
      learningEngine: {
        onSessionCompleted: async () => ({
          memoryNudge: { factsStored: 0, facts: [] },
          skillDraft: { slug: 'triage-abc', path: '/x' },
          publishError: 'found override',
        }),
      } as never,
    });
    await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
    expect(sendMessage).toHaveBeenCalledWith(
      'slack',
      's1',
      expect.objectContaining({
        content: expect.stringMatching(/Not published: found override/),
      }),
    );
  });

  it('says so when the skill was published without review', async () => {
    const { base, sendMessage } = deps({
      learningEngine: {
        onSessionCompleted: async () => ({
          memoryNudge: { factsStored: 0, facts: [] },
          skillDraft: {
            slug: 'triage-abc',
            path: '/x',
            name: 'Triage bugs',
            description: 'How to triage',
          },
          promotedPath: '/ws/skills/triage.md',
          promotedEntryId: 'abc123',
        }),
      } as never,
    });
    await createRunCompletedHandler(base)({ data: { sessionId: 's1' } });
    expect(sendMessage).toHaveBeenCalledWith(
      'slack',
      's1',
      expect.objectContaining({
        content: '✨ New skill learned: Triage bugs\nHow to triage',
        actions: [
          { label: '👀 View', command: '/draft triage-abc' },
          { label: '↩️ Undo', command: '/skills rollback abc123', once: true },
        ],
      }),
    );
  });
});
