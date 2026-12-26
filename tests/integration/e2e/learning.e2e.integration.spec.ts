/** Learning loop and bounded memory on a real platform (ADR-0041). */
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryProvider } from '@anvio/memory';
import {
  agentMd,
  bootE2E,
  gatewayYaml,
  lastUserText,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
} from './harness.js';

const ANVIO_YAML = `apiVersion: anvio.io/v1
kind: Workspace
metadata:
  name: e2e
spec:
  defaultAgent: e2e
  learning:
    skillReviewInterval: 3
`;

const MCP_YAML = `apiVersion: anvio.io/v1
kind: McpConfig
metadata:
  name: default
spec:
  firstCallApproval: false
  servers:
    calc:
      command: ${JSON.stringify(process.execPath)}
      args: [${JSON.stringify(path.join(__dirname, 'fixtures/official-mcp-server.mjs'))}]
      enabled: true
      transport: stdio
`;

const RECALL = { name: 'anvio_tools__memory_recall', arguments: { query: 'helm' } };

describe('learning loop on the real platform', () => {
  let h: E2EHarness | undefined;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (h) await removeWorkspace(h.workspacePath);
    h = undefined;
  });

  it('reviews skills once enough tools ran, and shows stored facts to an agent without a soul', async () => {
    vi.stubEnv('ANVIO_LEARNING_IDLE_MS', '600000');
    // "go N" makes N tool calls in one round, then answers.
    const provider = new ProgrammableProvider((request) => {
      const calls = Number(/^go (\d)$/.exec(lastUserText(request))?.[1] ?? 0);
      const answered = request.messages.at(-1)?.role === 'tool';
      return calls > 0 && !answered
        ? { toolCalls: Array.from({ length: calls }, () => RECALL) }
        : { text: 'done' };
    });
    h = await bootE2E({
      provider,
      files: { 'anvio.yaml': ANVIO_YAML, 'tools/gateway.yaml': gatewayYaml(['memory_recall']) },
    });
    const { platform, channel, workspacePath } = h;
    const drafts = async () =>
      (await fs.readdir(path.join(workspacePath, 'skills/_drafts')).catch(() => [])).filter((f) =>
        f.startsWith('e2e-'),
      );
    const savedCount = async (id: string) =>
      (await platform.workspace.sessions.get(id))?.metadata?.skillReviewToolCount;

    const sessionId = await h.say('go 2');
    await h.reply(sessionId);
    await vi.waitFor(async () => expect(await savedCount(sessionId)).toBe(2));

    const session = await platform.workspace.sessions.get(sessionId);
    await createMemoryProvider('filesystem', platform.workspace.storage).store({
      sessionId: 'older',
      userId: session!.userId,
      type: 'fact',
      content: 'deploys go through helm',
    });

    const cursor = channel.outbox.length;
    await h.say('go 1');
    await h.reply(sessionId, cursor);
    await vi.waitFor(async () => expect(await savedCount(sessionId)).toBe(3));
    await vi.waitFor(async () =>
      expect(
        (await platform.workspace.sessions.get(sessionId))?.metadata?.memoryReviewTurnCount,
      ).toBe(2),
    );
    expect(await drafts()).toEqual([]);
    // Frozen: a fact learned mid-session waits for the next one.
    expect(provider.requests.at(-1)!.systemPrompt).not.toContain('deploys go through helm');

    const other = await h.say('hello', 't2');
    await h.reply(other);
    expect(provider.requests.at(-1)!.systemPrompt).toContain('- deploys go through helm');

    const history = await platform.slashCommands.dispatch('/skills history', {
      channel: 'cli',
      sessionId,
      userId: 'u',
      isDm: true,
      argsRaw: 'history',
      argsList: ['history'],
    } as never);
    expect(history?.reply).toBe('No skill changes recorded.');

    // Shutdown runs the reviews that were waiting for a quiet session.
    await platform.shutdown();
    expect(await drafts()).toHaveLength(1);
    expect(await savedCount(sessionId)).toBe(0);
  });

  it('counts MCP calls towards a review, but not failed ones', async () => {
    vi.stubEnv('ANVIO_LEARNING_IDLE_MS', '600000');
    const add = (args: Record<string, unknown>) => ({
      name: 'anvio_mcp__calc__add',
      arguments: args,
    });
    const provider = new ProgrammableProvider((request) =>
      request.messages.at(-1)?.role === 'tool'
        ? { text: 'done' }
        : { toolCalls: [add({ a: 40, b: 2 }), add({ a: 1, b: 1 }), add({ a: 'x' })] },
    );
    h = await bootE2E({
      provider,
      files: { 'anvio.yaml': ANVIO_YAML, 'mcp/servers.yaml': MCP_YAML },
    });
    const { platform } = h;

    const sessionId = await h.say('add some numbers');
    await h.reply(sessionId);
    await vi.waitFor(async () =>
      expect(
        (await platform.workspace.sessions.get(sessionId))?.metadata?.skillReviewToolCount,
      ).toBe(2),
    );
    await platform.shutdown();
  }, 30_000);

  it('runs an agent with a learned Markdown skill and records its use', async () => {
    const provider = new ProgrammableProvider(() => ({ text: 'done' }));
    h = await bootE2E({
      provider,
      files: {
        'agents/e2e.md': agentMd('e2e', { skills: ['learned'] }),
        'skills/learned.md': '---\nname: Learned\ndescription: d\n---\nAlways tag releases.\n',
        'skills/viewed.md': '---\nname: Viewed\ndescription: d\n---\nText.\n',
      },
    });
    const sessionId = await h.say('hello');
    await h.reply(sessionId);
    expect(provider.requests.at(-1)!.systemPrompt).toContain('Always tag releases.');
    const usage = JSON.parse(
      await fs.readFile(path.join(h.workspacePath, 'audit/skill-usage.json'), 'utf-8'),
    );
    expect(usage.skills).toMatchObject({ learned: { uses: 1 } });

    await h.platform.toolGateway.call(
      { name: 'anvio_tools__skill_view', arguments: { slug: 'viewed' } },
      { sessionId, agentId: 'e2e', userId: 'u', channel: 'webchat' },
    );
    const after = JSON.parse(
      await fs.readFile(path.join(h.workspacePath, 'audit/skill-usage.json'), 'utf-8'),
    );
    expect(after.skills).toMatchObject({ viewed: { uses: 1 } });
    await h.shutdown();
  });
});
