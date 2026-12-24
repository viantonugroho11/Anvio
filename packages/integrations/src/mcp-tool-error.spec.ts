import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IntegrationRegistry } from './integration-registry.js';
import { createMcpBridge } from './mcp-bridge.js';

/** Bridge to a fake HTTP server that answers every tools/call with `result`. */
function bridgeReturning(result: unknown) {
  const methods: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (!init.body) return new Response(null, { status: 405 });
    const body = JSON.parse(String(init.body)) as { id?: number; method: string };
    methods.push(body.method);
    if (body.id === undefined) return new Response(null, { status: 202 });
    return Response.json({
      jsonrpc: '2.0',
      id: body.id,
      result:
        body.method === 'tools/call'
          ? result
          : {
              protocolVersion: '2025-06-18',
              capabilities: { tools: {} },
              serverInfo: { name: 'fake', version: '1' },
            },
    });
  });
  const entry = {
    id: 'remote',
    enabled: true,
    server: {
      transport: 'http' as const,
      url: 'https://mcp.example.com/mcp',
      headers: {},
      args: [],
      env: {},
      enabled: true,
    },
  };
  const registry = { get: async () => entry } as unknown as IntegrationRegistry;
  return { bridge: createMcpBridge(registry), methods };
}

const call = { serverId: 'remote', toolName: 'search' };

describe('MCP tool results with isError', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are reported as failed, with the text the server sent', async () => {
    const { bridge } = bridgeReturning({
      isError: true,
      content: [
        { type: 'text', text: 'permission denied' },
        { type: 'text', text: 'ask an admin' },
      ],
    });
    expect(await bridge.callTool(call)).toMatchObject({
      status: 'failed',
      error: 'permission denied\nask an admin',
    });
  });

  it('still carry a message when the server sent no text', async () => {
    const { bridge } = bridgeReturning({ isError: true, content: [] });
    expect(await bridge.callTool(call)).toMatchObject({
      status: 'failed',
      error: 'MCP tool reported an error without a message',
    });
  });

  it('keep the connection open: the server answered', async () => {
    const { bridge, methods } = bridgeReturning({
      isError: true,
      content: [{ type: 'text', text: 'no' }],
    });
    await bridge.callTool(call);
    await bridge.callTool(call);
    expect(methods.filter((method) => method === 'initialize')).toHaveLength(1);
  });

  it('do not affect successful results', async () => {
    const { bridge } = bridgeReturning({
      isError: false,
      content: [{ type: 'text', text: '{"ok":true}' }],
    });
    expect(await bridge.callTool(call)).toMatchObject({
      status: 'completed',
      output: { ok: true },
    });
  });
});
