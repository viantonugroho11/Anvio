import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpServerSpec } from '@anvio/core';
import { McpHttpClient } from './mcp-http-client.js';

type Tool = Record<string, unknown>;

/** The SDK's own server behind an in-process `fetch`. */
function fakeServer(pages: Tool[][], onCall: (name: string) => Promise<unknown> | unknown) {
  const state = { down: false, sessions: 0, calls: 0, pages, cursors: [] as unknown[] };
  let current: { server: Server; transport: WebStandardStreamableHTTPServerTransport } | undefined;

  const open = async () => {
    const server = new Server(
      { name: 'fake', version: '1' },
      { capabilities: { tools: { listChanged: true } } },
    );
    server.setRequestHandler(ListToolsRequestSchema, (request) => {
      const cursor = request.params?.cursor;
      state.cursors.push(cursor);
      const page = Number(cursor ?? 0);
      const more = page + 1 < state.pages.length;
      return {
        tools: state.pages[page],
        ...(more ? { nextCursor: String(page + 1) } : {}),
      } as never;
    });
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      state.calls += 1;
      return (await onCall(request.params.name)) as never;
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
    });
    await server.connect(transport);
    state.sessions += 1;
    current = { server, transport };
  };

  const fetchImpl = (async (input: string | URL, init: RequestInit) => {
    if (state.down) throw new TypeError('fetch failed');
    const request = new Request(input, init);
    const session = request.headers.get('mcp-session-id');
    if (!session) await open();
    else if (session !== current!.transport.sessionId) return new Response(null, { status: 404 });
    return current!.transport.handleRequest(request);
  }) as typeof fetch;

  return {
    state,
    fetchImpl,
    /** Forget the session, as a restarted server does. */
    restart: () => void (current = { ...current!, transport: { sessionId: 'gone' } as never }),
    announceChange: () => current!.server.sendToolListChanged(),
  };
}

const tool = (name: string, extra: Tool = {}): Tool => ({
  name,
  inputSchema: { type: 'object' },
  ...extra,
});
const text = (value: string) => ({ content: [{ type: 'text', text: value }] });

function clientFor(fetchImpl: typeof fetch, extra: Partial<McpServerSpec> = {}) {
  const client = new McpHttpClient(
    {
      url: 'https://mcp.example.com/mcp',
      transport: 'http',
      args: [],
      env: {},
      headers: {},
      enabled: true,
      ...extra,
    },
    { fetch: fetchImpl },
  );
  open.push(client);
  return client;
}
const open: McpHttpClient[] = [];

describe('MCP client on the official SDK', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(async () => {
    await Promise.all(open.splice(0).map((client) => client.close()));
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('follows every page of tools/list', async () => {
    const { fetchImpl, state } = fakeServer([[tool('a')], [tool('b')], [tool('c')]], () =>
      text(''),
    );
    const tools = await clientFor(fetchImpl).listTools();
    expect(tools.map((t) => t.name)).toEqual(['a', 'b', 'c']);
    expect(state.cursors).toEqual([undefined, '1', '2']);
  });

  it('keeps the good tools of a page that holds a malformed one', async () => {
    const { fetchImpl } = fakeServer([[tool('a'), { description: 'no name' }, { name: 'b' }]], () =>
      text(''),
    );
    const tools = await clientFor(fetchImpl).listTools();
    expect(tools.map((t) => t.name)).toEqual(['a', 'b']);
  });

  it('returns a result that does not match the outputSchema: the call has already run', async () => {
    const strict = tool('sum', {
      outputSchema: {
        type: 'object',
        properties: { total: { type: 'number' } },
        required: ['total'],
      },
    });
    const { fetchImpl } = fakeServer([[strict]], () => ({
      content: [],
      structuredContent: { total: 'three' },
    }));
    const client = clientFor(fetchImpl);
    await client.listTools();
    expect(await client.callTool('sum', {})).toEqual({ total: 'three' });
  });

  it('connects once for concurrent requests', async () => {
    const { fetchImpl, state } = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(fetchImpl);
    await Promise.all([client.listTools(), client.callTool('a', {}), client.callTool('a', {})]);
    expect(state.sessions).toBe(1);
  });

  it('reconnects and repeats a call the server refused for an expired session', async () => {
    const server = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(server.fetchImpl);
    await client.callTool('a', {});
    server.restart();
    expect(await client.callTool('a', {})).toBe('ok');
    expect(server.state.calls).toBe(2);
  });

  it('does not repeat a call whose connection was lost, but recovers on the next', async () => {
    const server = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(server.fetchImpl);
    await client.callTool('a', {});
    server.state.down = true;
    await expect(client.callTool('a', {})).rejects.toThrow('fetch failed');
    server.state.down = false;
    expect(server.state.calls).toBe(1);
    expect(await client.callTool('a', {})).toBe('ok');
  });

  it('pauses after three failed attempts and tries again later', async () => {
    const server = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(server.fetchImpl);
    server.state.down = true;
    for (let i = 0; i < 3; i++) await expect(client.start()).rejects.toThrow('fetch failed');
    server.state.down = false;
    await expect(client.start()).rejects.toThrow(
      /unavailable after 3 failed attempts.*fetch failed/,
    );

    vi.useFakeTimers({ now: Date.now() + 6_000, toFake: ['Date'] });
    expect(await client.callTool('a', {})).toBe('ok');
  });

  it('keeps the connection when a slow tool times out on a server that still answers', async () => {
    const server = fakeServer([[tool('slow'), tool('fast')]], (name) =>
      name === 'slow' ? new Promise(() => {}) : text('ok'),
    );
    const client = clientFor(server.fetchImpl, { timeoutSeconds: 1 });
    await expect(client.callTool('slow', {})).rejects.toThrow(/timed out/i);
    expect(await client.callTool('fast', {})).toBe('ok');
    expect(server.state.sessions).toBe(1);
  });

  it('reports tools/list_changed', async () => {
    const server = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(server.fetchImpl);
    const changed = new Promise<void>((resolve) => (client.onToolsChanged = resolve));
    await client.listTools();
    // The notification travels on a stream the client opens after connecting.
    await vi.waitFor(async () => {
      await server.announceChange();
      await Promise.race([changed, new Promise((_, no) => setTimeout(no, 20))]);
    });
  });

  it('signals a reconnect from a call only, never from listing', async () => {
    const server = fakeServer([[tool('a')]], () => text('ok'));
    const client = clientFor(server.fetchImpl);
    const changed = vi.fn();
    client.onToolsChanged = changed;
    await client.listTools();
    server.restart();
    await client.listTools();
    expect(changed).not.toHaveBeenCalled();
    server.restart();
    await client.callTool('a', {});
    await client.callTool('a', {});
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
