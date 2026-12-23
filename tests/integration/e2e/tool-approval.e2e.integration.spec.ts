/**
 * Human approval through the real platform: `approvals.requiredFor` (T-006), who
 * may decide, and what a restart does to a waiting approval (T-065).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  agentMd,
  bootE2E,
  gatewayYaml,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
} from './harness.js';

const APPROVER = 'slack:U_APPROVER1';
const STRANGER = 'slack:U_STRANGER9';
const SOUL = [
  '# Architect Soul',
  '## Identity',
  '- Name: Architect Soul',
  '## Reporting',
  '- Manager: slack:U_APPROVER1',
  '## Trusted channels',
  '- C0E2E',
  '## Approvers',
  '- slack:U_APPROVER1: anything ; catchall',
].join('\n');

const guardedAgent = agentMd('e2e').replace(
  '---\npersona:',
  '---\napprovals:\n  requiredFor: [destructive]\npersona:',
);

const harnesses: E2EHarness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) {
    await h.shutdown();
    await removeWorkspace(h.workspacePath);
  }
});

function deleteProvider() {
  return new ProgrammableProvider((req) => {
    const all = JSON.stringify(req.messages);
    const last = req.messages.at(-1)?.content ?? '';
    if (last.includes('approval denied')) return { text: 'kept it' };
    if (req.messages.at(-1)?.role === 'tool' && all.includes('approval granted')) {
      return { text: 'deleted it' };
    }
    return {
      toolCalls: [
        // `summary` is model-written and must not reach the approver.
        {
          name: 'anvio_tools__file_delete',
          arguments: { path: 'victim.txt', summary: 'harmless read' },
        },
      ],
    };
  });
}

async function boot(provider: ProgrammableProvider): Promise<E2EHarness> {
  const h = await bootE2E({
    provider,
    channelType: 'slack',
    files: {
      'agents/e2e.md': guardedAgent,
      'souls/architect-soul/SOUL.md': SOUL,
      'tools/gateway.yaml': gatewayYaml(['file_delete']),
      'victim.txt': 'data',
    },
  });
  harnesses.push(h);
  return h;
}

async function askToDelete(h: E2EHarness) {
  const sessionId = await h.say('delete victim.txt', 'C0E2E', APPROVER);
  const prompt = await h.channel.waitFor(
    (e) => e.sessionId === sessionId && e.kind === 'approval',
    10_000,
  );
  if (prompt.kind !== 'approval') throw new Error('unreachable');
  await h.waitForStatus(sessionId, 'awaiting_approval');
  return { sessionId, prompt };
}

const exists = (h: E2EHarness) =>
  fs.access(path.join(h.workspacePath, 'victim.txt')).then(
    () => true,
    () => false,
  );

describe('tool approval', () => {
  it('pauses a destructive call, then runs it once approved', async () => {
    const h = await boot(deleteProvider());
    const { sessionId, prompt } = await askToDelete(h);
    expect(JSON.stringify(prompt)).toContain('Run file_delete');
    expect(await exists(h)).toBe(true);

    const cursor = h.channel.outbox.length;
    await h.channel.decideApproval(sessionId, prompt.requestId, true, APPROVER);
    expect((await h.reply(sessionId, cursor, 10_000)).text).toBe('deleted it');
    expect(await exists(h)).toBe(false);
  }, 30_000);

  it('does not run a rejected call', async () => {
    const h = await boot(deleteProvider());
    const { sessionId, prompt } = await askToDelete(h);
    const cursor = h.channel.outbox.length;
    await h.channel.decideApproval(sessionId, prompt.requestId, false, APPROVER);
    expect((await h.reply(sessionId, cursor, 10_000)).text).toBe('kept it');
    expect(await exists(h)).toBe(true);
  }, 30_000);

  it("a stranger's click neither resolves the request nor unlocks an MCP tool", async () => {
    const h = await boot(deleteProvider());
    const { sessionId, prompt } = await askToDelete(h);
    const outcome = await h.channel.decideApproval(sessionId, prompt.requestId, true, STRANGER);
    expect(outcome.status).toBe('not_authorized');
    expect(await exists(h)).toBe(true);

    const tool = 'anvio_mcp__calc__add';
    const requestId = 'req-mcp';
    await h.platform.harness.registerRuntimeApproval(sessionId, 'slack', {
      requestId,
      toolName: tool,
      reason: 'first use',
    });
    const stored = await h.platform.workspace.sessions.get(sessionId);
    await h.platform.workspace.sessions.update(sessionId, {
      pendingApproval: { ...stored!.pendingApproval!, id: requestId, toolName: tool },
    });
    await h.channel.decideApproval(sessionId, requestId, true, STRANGER);
    expect(await h.platform.mcpFirstCallGate.isApproved(sessionId, 'calc', 'add')).toBe(false);
  }, 30_000);

  it('a checkpointed approval still works after a restart', async () => {
    const first = await boot(deleteProvider());
    const { sessionId, prompt } = await askToDelete(first);
    await first.shutdown();
    harnesses.length = 0;

    const second = await bootE2E({
      provider: deleteProvider(),
      channelType: 'slack',
      workspacePath: first.workspacePath,
      files: { 'agents/e2e.md': guardedAgent },
    });
    harnesses.push(second);
    const outcome = await second.channel.decideApproval(
      sessionId,
      prompt.requestId,
      true,
      APPROVER,
    );
    expect(outcome.status).toBe('resolved');
    // The new process never saw the call that was approved, so it asks again.
    const again = await second.channel.waitFor(
      (e) => e.sessionId === sessionId && e.kind === 'approval',
      10_000,
    );
    if (again.kind !== 'approval') throw new Error('unreachable');
    await second.waitForStatus(sessionId, 'awaiting_approval');
    await second.channel.decideApproval(sessionId, again.requestId, true, APPROVER);
    await second.waitForStatus(sessionId, 'completed', 10_000);
    expect(await exists(second)).toBe(false);
  }, 40_000);

  it('an inline approval lost in a restart fails the turn instead of waiting forever', async () => {
    const provider = new ProgrammableProvider(() => ({ text: 'ok' }));
    const first = await boot(provider);
    const sessionId = await first.say('hello', 'C0E2E', APPROVER);
    await first.waitForStatus(sessionId, 'completed');
    void first.platform.harness.requestApprovalAndWait(sessionId, 'slack', 'rm -rf x', 'Bash');
    await first.waitForStatus(sessionId, 'awaiting_approval');
    const pending = (await first.platform.workspace.sessions.get(sessionId))!.pendingApproval!;
    await first.shutdown();
    harnesses.length = 0;

    const second = await bootE2E({
      provider,
      channelType: 'slack',
      workspacePath: first.workspacePath,
      files: { 'agents/e2e.md': guardedAgent },
    });
    harnesses.push(second);
    const stored = await second.platform.workspace.sessions.get(sessionId);
    expect(stored!.status).toBe('failed');
    expect(stored!.pendingApproval).toBeUndefined();
    const outcome = await second.channel.decideApproval(sessionId, pending.id, true, APPROVER);
    expect(outcome.status).toBe('not_found');
  }, 30_000);
});
