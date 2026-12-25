/**
 * Claude Code records a session's system prompt and reuses it on resume, so a
 * long-lived chat kept the prompt it started with. Runs the real Claude Code
 * against a local stand-in for the API; no account or network is needed.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeRequest } from '@anvio/core';
import { ClaudeCodeRuntimeProvider } from '@anvio/runtimes';

let server: Server;
let dir: string;
let systemPrompts: string[];

beforeEach(async () => {
  systemPrompts = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (!/\/v1\/messages(\?|$)/.test(req.url ?? '')) {
        res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
        return;
      }
      const { system, model } = JSON.parse(body) as { system?: unknown; model: string };
      systemPrompts.push(JSON.stringify(system));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const event of answer(model)) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  dir = await mkdtemp(path.join(tmpdir(), 'anvio-claude-prompt-'));
  vi.stubEnv('ANTHROPIC_BASE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv('CLAUDE_CONFIG_DIR', dir);
  vi.stubEnv('HOME', dir);
  vi.stubEnv('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

it('sends the current system prompt when it resumes a session', async () => {
  const provider = new ClaudeCodeRuntimeProvider({ oauthToken: 'test-token', cwd: dir });

  const first = await provider.run(request('PROMPT-BEFORE'));
  expect(first.vendorSessionId).toBeTruthy();
  expect(systemPrompts.at(-1)).toContain('PROMPT-BEFORE');

  const second = await provider.run(request('PROMPT-AFTER', first.vendorSessionId));
  expect(second.vendorSessionId).toBe(first.vendorSessionId);
  expect(systemPrompts.at(-1)).toContain('PROMPT-AFTER');
  expect(systemPrompts.at(-1)).not.toContain('PROMPT-BEFORE');
}, 60_000);

function request(systemPrompt: string, vendorSessionId?: string): RuntimeRequest {
  return {
    session: {
      id: 'sess-1',
      userId: 'user-1',
      agentId: 'assistant',
      channel: 'cli',
      state: {
        status: 'idle',
        messages: [],
        ...(vendorSessionId
          ? { metadata: { vendorSessions: { 'claude-code': vendorSessionId } } }
          : {}),
      },
      lastActiveAt: new Date(),
    },
    agent: {
      apiVersion: 'anvio.io/v1',
      kind: 'Agent',
      metadata: { name: 'assistant', version: '1.0.0' },
      spec: {
        description: 'Assistant',
        persona: 'default',
        skills: [],
        tools: [],
        model: { provider: 'anthropic', model: 'claude-sonnet-5', maxTokens: 1024 },
      },
    } as RuntimeRequest['agent'],
    input: { content: 'hello' },
    systemPrompt,
  };
}

function answer(model: string) {
  return [
    {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 1 },
    },
    { type: 'message_stop' },
  ];
}
