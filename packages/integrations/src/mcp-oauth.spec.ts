import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServerSpec } from '@anvio/core';
import type { IntegrationRegistry } from './integration-registry.js';
import { createMcpBridge } from './mcp-bridge.js';
import { loginMcpServer, type McpOAuthStore } from './mcp-oauth.js';

async function readBody(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return body;
}

/** MCP server and authorization server in one, with tokens the test can expire. */
async function startServer() {
  const state = { valid: new Set<string>(), grants: [] as string[], issued: 0, revoked: false };
  const server: Server = createServer((request, response) => {
    void (async () => {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const path = new URL(request.url!, base).pathname;
      const json = (status: number, body: unknown, headers = {}) =>
        response
          .writeHead(status, { 'content-type': 'application/json', ...headers })
          .end(JSON.stringify(body));
      const body = await readBody(request);

      if (path.startsWith('/.well-known/oauth-protected-resource')) {
        return json(200, { resource: `${base}/mcp`, authorization_servers: [base] });
      }
      if (path.startsWith('/.well-known/oauth-authorization-server')) {
        return json(200, {
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
        });
      }
      if (path === '/register') return json(201, { ...JSON.parse(body), client_id: 'client-1' });
      if (path === '/token') {
        const form = new URLSearchParams(body);
        state.grants.push(form.get('grant_type')!);
        if (state.revoked) return json(400, { error: 'invalid_grant' });
        const token = `access-${++state.issued}`;
        state.valid = new Set([token]);
        return json(200, { access_token: token, token_type: 'Bearer', refresh_token: 'refresh-1' });
      }
      if (path !== '/mcp') return response.writeHead(404).end();
      const token = request.headers.authorization?.replace('Bearer ', '') ?? '';
      if (!state.valid.has(token)) {
        const metadata = `${base}/.well-known/oauth-protected-resource/mcp`;
        return json(401, {}, { 'www-authenticate': `Bearer resource_metadata="${metadata}"` });
      }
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
          : { tools: [{ name: 'whoami' }] };
      return json(200, { jsonrpc: '2.0', id: message.id, result });
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  return { state, url, close: () => server.close() };
}

function memoryStore(): McpOAuthStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    load: async (id) => data.get(id) ?? null,
    save: async (id, payload) => void data.set(id, payload),
    delete: async (id) => void data.delete(id),
  };
}

describe('MCP OAuth', () => {
  let remote: Awaited<ReturnType<typeof startServer>>;
  let store: ReturnType<typeof memoryStore>;
  let spec: McpServerSpec;

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    remote = await startServer();
    store = memoryStore();
    spec = {
      url: remote.url,
      transport: 'http',
      auth: 'oauth',
      args: [],
      env: {},
      headers: {},
      enabled: true,
    };
  });
  afterEach(() => {
    remote.close();
    vi.restoreAllMocks();
  });

  const bridge = (oauthStore?: McpOAuthStore) =>
    createMcpBridge(
      {
        get: async () => ({ id: 'remote', enabled: true, server: spec }),
      } as unknown as IntegrationRegistry,
      { oauthStore },
    );

  const callbackOf = (authorizationUrl: string, state?: string) => {
    const params = new URL(authorizationUrl).searchParams;
    const callback = new URL(params.get('redirect_uri')!);
    callback.searchParams.set('code', 'code-1');
    callback.searchParams.set('state', state ?? params.get('state')!);
    return callback.toString();
  };
  const login = () =>
    loginMcpServer({
      serverId: 'remote',
      spec,
      store,
      openUrl: (url) => void fetch(callbackOf(url)),
    });

  it('logs in through the browser callback, and the gateway uses the tokens', async () => {
    let shown = '';
    await loginMcpServer({
      serverId: 'remote',
      spec,
      store,
      openUrl: (url) => {
        shown = url;
        void fetch(callbackOf(url));
      },
    });
    expect(new URL(shown).searchParams.get('code_challenge_method')).toBe('S256');
    const live = bridge(store);
    expect(await live.listTools('remote')).toHaveLength(1);
    await live.close();
  });

  it('accepts the pasted redirect URL', async () => {
    let paste!: (url: string) => void;
    await loginMcpServer({
      serverId: 'remote',
      spec,
      store,
      pastedUrl: new Promise((resolve) => (paste = resolve)),
      openUrl: (url) => paste(callbackOf(url)),
    });
    expect(store.data.has('remote')).toBe(true);
  });

  it('ignores a callback with a foreign state', async () => {
    let status = 0;
    const attempt = loginMcpServer({
      serverId: 'remote',
      spec,
      store,
      timeoutMs: 300,
      openUrl: (url) => void fetch(callbackOf(url, 'evil')).then((r) => (status = r.status)),
    });
    await expect(attempt).rejects.toThrow('Login timed out');
    expect(status).toBe(400);
    expect(remote.state.grants).toEqual([]);
  });

  it('refreshes an expired token and stores the new one', async () => {
    await login();
    remote.state.valid.clear();
    const live = bridge(store);
    expect(await live.listTools('remote')).toHaveLength(1);
    expect(remote.state.grants).toEqual(['authorization_code', 'refresh_token']);
    expect(store.data.get('remote')).toContain('access-2');
    await live.close();
  });

  it('asks for a login when there is none, when it was revoked, or when the URL changed', async () => {
    const message = 'MCP server remote needs a login. Run: anvio mcp login remote';
    const errorOf = async (oauthStore?: McpOAuthStore) => {
      const live = bridge(oauthStore);
      expect(await live.listTools('remote')).toEqual([]);
      await live.close();
      return live.getListError('remote');
    };
    expect(await errorOf(store)).toBe(message);
    expect(await errorOf()).toContain('ANVIO_CONNECTION_ENCRYPTION_KEY');

    await login();
    const url = spec.url;
    spec = { ...spec, url: 'http://127.0.0.1:1/mcp' };
    expect(await errorOf(store)).toBe(message);

    spec = { ...spec, url };
    remote.state.valid.clear();
    remote.state.revoked = true;
    expect(await errorOf(store)).toBe(message);
  });
});
