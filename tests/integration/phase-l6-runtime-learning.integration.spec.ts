import { describe, expect, it } from 'vitest';
import { LearningEngine, ToolUseBuffer } from '@anvio/learning';
import { ToolGateway } from '@anvio/tools';
import { createMemoryProvider } from '@anvio/memory';
import { SkillLedger, Workspace } from '@anvio/workspace';
import { parseSoulDefinitionMd } from '@anvio/core';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

describe('Phase L6 — runtime skill self-improve', () => {
  // Auto-publish is opt-in since audit T-001: the soul must set requireApproval: false.
  const optInSoul = parseSoulDefinitionMd(
    '---\nevolution:\n  requireApproval: false\n---\n# Opt-in\n',
    'opt-in',
  );

  it('reviews tool use after the run and publishes when the soul opts in', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-l6-'));
    await Workspace.init(tmp);
    const ws = await Workspace.open(tmp);
    const memory = createMemoryProvider('filesystem', ws.storage);
    const learning = new LearningEngine(memory, tmp, { ledger: new SkillLedger(tmp) });
    const buffer = new ToolUseBuffer();
    const gateway = await ToolGateway.load(tmp, {
      memoryRecall: async () => [
        { sessionId: 'old', userId: 'u1', type: 'fact', content: 'deploys go through helm' },
      ],
    });
    gateway.setOnToolCompleted((ctx, call, result) =>
      buffer.record(ctx.sessionId, call.name, JSON.stringify(result.output ?? null)),
    );

    const result = await gateway.call(
      { name: 'anvio_tools__memory_recall', arguments: { query: 'deploys' } },
      { sessionId: 's1', agentId: 'architect', userId: 'u1' },
    );
    expect(result.status).toBe('completed');
    // The tool call itself writes nothing; learning waits for the review.
    expect(await learning.listDrafts()).toHaveLength(0);

    const reviewed = await learning.onSessionCompleted({
      sessionId: 's1',
      userId: 'u1',
      agentId: 'architect',
      messages: [{ role: 'user', content: 'how do we deploy?' }],
      toolOutcomes: buffer.outcomes('s1'),
      skillReviewDue: true,
      soul: optInSoul,
    });
    expect(await learning.listDrafts()).toHaveLength(1);
    expect(await fs.readFile(reviewed.promotedPath!, 'utf-8')).toContain('helm');
  });

  it('skips session-end learning when soul evolution disabled', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-l6-session-skip-'));
    await Workspace.init(tmp);
    const ws = await Workspace.open(tmp);
    const memory = createMemoryProvider('filesystem', ws.storage);
    const learning = new LearningEngine(memory, tmp);

    const result = await learning.onSessionCompleted({
      sessionId: 's-denied',
      userId: 'u1',
      agentId: 'architect',
      messages: [
        { role: 'user', content: 'remember: prefer TypeScript' },
        { role: 'assistant', content: 'noted — will prefer TypeScript' },
      ],
      soul: {
        apiVersion: 'anvio.io/v1',
        kind: 'Soul',
        metadata: { slug: 'locked-soul', version: '1.0.0' },
        spec: {
          name: 'Locked',
          identity: { name: 'Locked', role: 'test' },
          evolution: { allowAutoUpdate: false, requireApproval: false },
        },
      },
    });

    expect(result.skipped).toBe('soul evolution disabled');
    expect(result.memoryNudge).toEqual({ factsStored: 0, facts: [] });
    expect(result.sessionSummary).toBeUndefined();
    expect(result.skillDraft).toBeUndefined();

    const drafts = await learning.listDrafts();
    expect(drafts).toHaveLength(0);
  });
});
