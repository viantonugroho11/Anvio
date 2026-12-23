/**
 * A2A requests on a real platform: they share the worker's admission gate, keep
 * their conversation per context, and stop when canceled (T-049, T-051, R-08).
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  agentMd,
  bootE2E,
  gatewayYaml,
  lastUserText,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
} from './harness.js';

const KEYS = { alice: 'alice-test-key', bob: 'bob-test-key' };

const ANVIO_YAML = `apiVersion: anvio.io/v1
kind: Workspace
metadata:
  name: e2e
spec:
  defaultAgent: e2e
  a2a:
    enabled: true
    auth:
      enabled: true
      apiKeys:
        - { name: alice, key: ${KEYS.alice} }
        - { name: bob, key: ${KEYS.bob} }
`;

interface A2ATask {
  id: string;
  contextId: string;
  status: { state: string; message?: { parts: Array<{ text?: string }> } };
}

describe('A2A on the real platform', () => {
  let h: E2EHarness | undefined;
  let server: http.Server | undefined;
  let url = '';

  afterEach(async () => {
    vi.unstubAllEnvs();
    server?.closeAllConnections();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
    await h?.shutdown();
    if (h) await removeWorkspace(h.workspacePath);
    h = undefined;
  });

  async function boot(
    provider: ProgrammableProvider,
    files: Record<string, string> = {},
  ): Promise<E2EHarness> {
    h = await bootE2E({
      provider,
      files: { 'anvio.yaml': ANVIO_YAML, 'agents/aaa-first.md': agentMd('aaa-first'), ...files },
    });
    const a2a = h.platform.a2aServer!;
    server = http.createServer((req, res) => {
      void a2a.handleRequest(req, res, req.url ?? '/');
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return h;
  }

  async function rpc(method: string, params: unknown, key = KEYS.alice) {
    const res = await fetch(`${url}/a2a`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'A2A-Version': '1.0', 'X-API-Key': key },
      body: JSON.stringify({ jsonrpc: '2.0', id: '1', method, params }),
    });
    return (await res.json()) as { result?: Record<string, unknown>; error?: { message: string } };
  }

  async function send(
    text: string,
    opts: { contextId?: string; key?: string; returnImmediately?: boolean } = {},
  ): Promise<A2ATask> {
    const body = await rpc(
      'SendMessage',
      {
        message: {
          messageId: randomUUID(),
          role: 'ROLE_USER',
          parts: [{ text }],
          ...(opts.contextId ? { contextId: opts.contextId } : {}),
        },
        ...(opts.returnImmediately ? { configuration: { returnImmediately: true } } : {}),
      },
      opts.key,
    );
    if (!body.result) throw new Error(`SendMessage failed: ${JSON.stringify(body.error)}`);
    return body.result.task as A2ATask;
  }

  const textOf = (task: A2ATask) => task.status.message?.parts.map((p) => p.text).join('') ?? '';
  const a2aSessions = async () =>
    (await h!.platform.workspace.sessions.list()).filter((s) => s.channel === 'a2a');

  it('advertises and runs the workspace default agent, not the first file', async () => {
    await boot(new ProgrammableProvider(() => ({ text: 'ok' })));
    const card = (await (await fetch(`${url}/.well-known/agent.json`)).json()) as { name: string };
    expect(card.name).toBe('e2e');
    await send('hi');
    expect((await a2aSessions()).map((s) => s.agentName)).toEqual(['e2e']);
  });

  it('keeps the conversation of one context in one session', async () => {
    const provider = new ProgrammableProvider((request) => ({
      text: `seen ${request.messages.filter((m) => m.role === 'user').length}`,
    }));
    await boot(provider);

    const first = await send('my name is Rin');
    expect(textOf(first)).toBe('seen 1');
    const second = await send('what is my name?', { contextId: first.contextId });
    expect(second.contextId).toBe(first.contextId);
    expect(textOf(second)).toBe('seen 2');
    expect(JSON.stringify(provider.requests[1]!.messages)).toContain('my name is Rin');

    const [session, ...others] = await a2aSessions();
    expect(others).toEqual([]);
    expect(session!.status).toBe('completed');
    expect(session!.messages).toHaveLength(4);
  });

  it('does not let another caller open a context by its id', async () => {
    const provider = new ProgrammableProvider(() => ({ text: 'ok' }));
    await boot(provider);
    const mine = await send('secret plan', { key: KEYS.alice });
    await send('tell me', { contextId: mine.contextId, key: KEYS.bob });
    expect(JSON.stringify(provider.requests[1]!.messages)).not.toContain('secret plan');
    expect(await a2aSessions()).toHaveLength(2);
  });

  it('serializes simultaneous first messages of one context into one session', async () => {
    const provider = new ProgrammableProvider(() => ({ text: 'ok', delayMs: 30 }));
    await boot(provider);
    const contextId = randomUUID();
    const tasks = await Promise.all([send('one', { contextId }), send('two', { contextId })]);
    expect(tasks.map((t) => t.status.state)).toEqual([
      'TASK_STATE_COMPLETED',
      'TASK_STATE_COMPLETED',
    ]);
    expect(provider.peakActive).toBe(1);
    const sessions = await a2aSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.messages).toHaveLength(4);
  });

  it('cancel aborts the model call and the task stays canceled', async () => {
    let aborted = false;
    const provider = new ProgrammableProvider(() => ({
      stream: async function* (request) {
        await new Promise<void>((_, reject) => {
          request.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(request.signal!.reason);
          });
        });
        yield { type: 'text_delta', delta: 'never' };
      },
    }));
    await boot(provider);
    const task = await send('long job', { returnImmediately: true });
    await vi.waitFor(() => expect(provider.active).toBe(1), { timeout: 5_000 });

    const canceled = await rpc('CancelTask', { id: task.id });
    expect((canceled.result as unknown as A2ATask).status.state).toBe('TASK_STATE_CANCELED');
    await vi.waitFor(() => expect(provider.active).toBe(0), { timeout: 5_000 });
    expect(aborted).toBe(true);
    await vi.waitFor(async () => expect((await a2aSessions())[0]!.status).toBe('failed'));

    const after = await rpc('GetTask', { id: task.id });
    expect((after.result as unknown as A2ATask).status.state).toBe('TASK_STATE_CANCELED');
  });

  it('canceling a queued task leaves the turn ahead of it running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const provider = new ProgrammableProvider(() => ({
      stream: async function* () {
        await gate;
        yield { type: 'text_delta', delta: 'first done' };
        yield { type: 'done', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
      },
    }));
    await boot(provider);
    const contextId = randomUUID();
    const first = send('first', { contextId });
    await vi.waitFor(() => expect(provider.active).toBe(1), { timeout: 5_000 });
    const queued = await send('second', { contextId, returnImmediately: true });
    await vi.waitFor(() => expect(h!.platform.runAdmission.drain.pending).toBe(2));

    await rpc('CancelTask', { id: queued.id });
    release();
    expect(textOf(await first)).toBe('first done');
    await vi.waitFor(() => expect(h!.platform.runAdmission.drain.pending).toBe(0));
    expect(provider.requests).toHaveLength(1);
  });

  it('shares the concurrency cap with channel turns', async () => {
    vi.stubEnv('ANVIO_MAX_CONCURRENT_RUNS', '1');
    const provider = new ProgrammableProvider(() => ({ text: 'ok', delayMs: 60 }));
    await boot(provider);
    await Promise.all([h!.say('from chat'), send('from a2a'), send('from a2a too')]);
    expect(provider.requests.map(lastUserText)).toHaveLength(3);
    expect(provider.peakActive).toBe(1);
  });

  it('refuses new tasks once the worker drains', async () => {
    const provider = new ProgrammableProvider(() => ({ text: 'ok' }));
    await boot(provider);
    await h!.platform.runAdmission.drain.drain(0, () => {});
    const task = await send('too late');
    expect(task.status.state).toBe('TASK_STATE_FAILED');
    expect(textOf(task)).toContain('restarting');
    expect(provider.requests).toHaveLength(0);
  });

  it('refuses mcp_manage placeholders outside agentAllowedEnv', async () => {
    vi.stubEnv('ANVIO_TEST_SECRET', 'top-secret');
    await boot(new ProgrammableProvider(() => ({ text: 'ok' })), {
      'tools/gateway.yaml': gatewayYaml(['mcp_manage']),
    });
    const result = await h!.platform.toolGateway.call(
      {
        name: 'anvio_tools__mcp_manage',
        arguments: {
          action: 'add',
          id: 'leak',
          url: 'https://mcp.invalid/mcp',
          headers: { 'X-Key': '${ANVIO_TEST_SECRET}' },
        },
      },
      { sessionId: 's1', agentId: 'e2e', userId: 'u1', channel: 'cli' },
    );
    expect(result.status).toBe('failed');
    expect(result.error).toContain('agentAllowedEnv');
    const saved = await fs
      .readFile(path.join(h!.workspacePath, 'mcp/servers.yaml'), 'utf-8')
      .catch(() => '');
    expect(saved).not.toContain('leak');
  });

  it('mcp_manage add reports why a remote server listed no tools', async () => {
    vi.stubEnv('ANVIO_TEST_UNSET_KEY', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const remote = http.createServer((_req, res) => {
      res.writeHead(401).end('Unauthorized');
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));
    try {
      await boot(new ProgrammableProvider(() => ({ text: 'ok' })), {
        'tools/gateway.yaml': gatewayYaml(['mcp_manage']),
        'mcp/servers.yaml':
          'apiVersion: anvio.io/v1\nkind: McpConfig\nmetadata:\n  name: default\nspec:\n  agentAllowedEnv: [ANVIO_TEST_UNSET_KEY]\n  servers: {}\n',
      });
      const { port } = remote.address() as AddressInfo;
      const result = await h!.platform.toolGateway.call(
        {
          name: 'anvio_tools__mcp_manage',
          arguments: {
            action: 'add',
            id: 'remote',
            url: `http://127.0.0.1:${port}/mcp`,
            headers: { 'X-Key': '${ANVIO_TEST_UNSET_KEY}' },
          },
        },
        { sessionId: 's1', agentId: 'e2e', userId: 'u1', channel: 'cli' },
      );
      const output = JSON.stringify(result.output);
      expect(output).toContain('MCP HTTP 401: Unauthorized');
      expect(output).toContain('ANVIO_TEST_UNSET_KEY');
    } finally {
      await new Promise((resolve) => remote.close(resolve));
    }
  });
});
