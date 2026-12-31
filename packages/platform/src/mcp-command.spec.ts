import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createIntegrationRegistry,
  createMcpBridge,
  type McpOAuthStore,
} from '@anvio/integrations';
import { FilesystemStorageProvider } from '@anvio/storage';
import { createMcpCommand } from './mcp-command.js';

/** MCP server that wants a login when `token` is set, and its authorization server. */
async function startRemote(token?: string) {
  const server: Server = createServer((request, response) => {
    void (async () => {
      let body = '';
      for await (const chunk of request) body += String(chunk);
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const json = (status: number, value: unknown) =>
        response
          .writeHead(status, { 'content-type': 'application/json' })
          .end(JSON.stringify(value));
      const route = new URL(request.url!, base).pathname;
      if (token && route.startsWith('/.well-known/oauth-protected-resource')) {
        return json(200, { resource: `${base}/mcp`, authorization_servers: [base] });
      }
      if (token && route.startsWith('/.well-known/oauth-authorization-server')) {
        return json(200, {
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
        });
      }
      if (route === '/register') return json(201, { ...JSON.parse(body), client_id: 'c1' });
      if (route === '/token') return json(200, { access_token: token, token_type: 'Bearer' });
      if (route !== '/mcp') return response.writeHead(404).end();
      if (token && request.headers.authorization !== `Bearer ${token}`) return json(401, {});
      if (request.method !== 'POST') return response.writeHead(405).end();
      const message = JSON.parse(body) as { id?: number; method: string };
      if (message.id === undefined) return response.writeHead(202).end();
      const result =
        message.method === 'initialize'
          ? {
              protocolVersion: '2025-06-18',
              capabilities: { tools: {} },
              serverInfo: { name: 'fake', version: '1' },
            }
          : { tools: [{ name: 'whoami', inputSchema: { type: 'object' } }] };
      return json(200, { jsonrpc: '2.0', id: message.id, result });
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` };
}

describe('/mcp', () => {
  let root: string;
  const cleanup: Array<() => unknown> = [];

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-mcp-command-'));
  });
  afterEach(async () => {
    for (const run of cleanup.splice(0).reverse()) await run();
    await fs.rm(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  async function setup(token?: string) {
    const remote = await startRemote(token);
    const data = new Map<string, string>();
    const oauthStore: McpOAuthStore = {
      load: async (id) => data.get(id) ?? null,
      save: async (id, payload) => void data.set(id, payload),
      delete: async (id) => void data.delete(id),
    };
    const registry = createIntegrationRegistry(new FilesystemStorageProvider(root));
    const bridge = createMcpBridge(registry, { oauthStore });
    cleanup.push(
      () => remote.server.close(),
      () => remote.server.closeAllConnections(),
      () => bridge.close(),
    );
    const reloadCatalog = vi.fn(async () => undefined);
    const command = createMcpCommand({
      registry,
      bridge,
      oauthStore,
      reloadCatalog,
      mayManage: (_channel, userId) => userId === 'slack:BOSS',
    });
    const send = async (argsRaw: string, userId = 'slack:BOSS') => {
      const argsList = argsRaw.split(' ').filter(Boolean);
      const ctx = { channel: 'slack', sessionId: 's', threadId: 't', isDm: false };
      return (await command.handler({ ...ctx, userId, argsRaw, argsList })).reply!;
    };
    return { url: remote.url, registry, reloadCatalog, send };
  }

  it('registers and connects a server that needs no login', async () => {
    const { url, registry, reloadCatalog, send } = await setup();
    expect(await send(`register docs <${url}>`)).toMatch(
      /docs is connected with 1 tools: `whoami`/,
    );
    expect(await registry.get('docs')).toMatchObject({ enabled: true, server: { url } });
    expect(reloadCatalog).toHaveBeenCalled();
    expect(await send(`register docs ${url}`)).toMatch(/already registered/);
  });

  it('logs in with the address the browser ended on', async () => {
    const { url, registry, send } = await setup('secret-1');
    const reply = await send(`register docs ${url}`);
    expect((await registry.get('docs'))?.enabled).toBe(false);

    const params = new URL(/Open (\S+)/.exec(reply)![1]!).searchParams;
    const callback = new URL(params.get('redirect_uri')!);
    callback.search = new URLSearchParams({ code: 'x', state: params.get('state')! }).toString();
    expect(await send(`connect docs ${callback}`)).toMatch(/connected with 1 tools/);
    expect(await registry.get('docs')).toMatchObject({ enabled: true, server: { auth: 'oauth' } });
    expect(await fs.readFile(path.join(root, 'mcp/servers.yaml'), 'utf-8')).not.toContain(
      'secret-1',
    );
    expect(await send(`connect docs ${callback}`)).toMatch(/No login is waiting/);
  });

  it('rejects an address from another login, and a new login replaces a waiting one', async () => {
    const { url, registry, send } = await setup('secret-1');
    await send(`register docs ${url}`);
    expect(await send('connect docs')).toMatch(/needs a login/);
    const foreign = 'http://127.0.0.1:1/callback?code=x&state=other';
    expect(await send(`connect docs ${foreign}`)).toMatch(/state does not match/);
    expect((await registry.get('docs'))?.enabled).toBe(false);
  });

  it('keeps a server that cannot be reached turned off', async () => {
    const { registry, send } = await setup();
    expect(await send('register down http://127.0.0.1:1/mcp')).toMatch(/Server down failed/);
    expect((await registry.get('down'))?.enabled).toBe(false);
  });

  it('lets only the manager add or connect servers', async () => {
    const { url, registry, send } = await setup();
    expect(await send(`register docs ${url}`, 'slack:OTHER')).toMatch(/Only the manager/);
    expect(await send('connect docs', 'slack:OTHER')).toMatch(/Only the manager/);
    expect(await registry.list()).toEqual([]);
    expect(await send('list', 'slack:OTHER')).toBe('No MCP servers configured.');
  });

  it.each([
    ['register docs http://example.com/mcp', /must be https/],
    ['register docs https://user:pass@example.com/mcp', /leave passwords/],
    ['register docs https://example.com/?k=${SECRET}', /leave passwords and variables/],
    ['register ../x https://example.com/mcp', /id must be/],
    ['register docs', /Usage/],
    ['connect nope', /Unknown server/],
  ])('refuses %s', async (input, message) => {
    const { registry, send } = await setup();
    expect(await send(input)).toMatch(message);
    expect(await registry.list()).toEqual([]);
  });
});
