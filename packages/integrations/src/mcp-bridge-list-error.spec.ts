import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMcpBridge } from './mcp-bridge.js';
import type { IntegrationRegistry } from './integration-registry.js';

/** A failed remote listing returns no tools (ADR-0037); the reason must stay reachable. */
describe('McpBridge.getListError', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const registry = {
    get: async () => ({
      id: 'remote',
      enabled: true,
      server: { url: 'https://mcp.example.com/mcp', transport: 'http', headers: {} },
    }),
  } as unknown as IntegrationRegistry;

  it('keeps the reason a remote listing failed and clears it once listing works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('Unauthorized', { status: 401 }));
    const bridge = createMcpBridge(registry);

    expect(await bridge.listTools('remote')).toEqual([]);
    expect(bridge.getListError('remote')).toBe('MCP HTTP 401: Unauthorized');

    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { id } = JSON.parse(String(init.body)) as { id?: number };
      if (id == null) return new Response(null, { status: 202 });
      return Response.json({ jsonrpc: '2.0', id, result: { tools: [{ name: 'whoami' }] } });
    });
    expect(await bridge.listTools('remote')).toHaveLength(1);
    expect(bridge.getListError('remote')).toBeUndefined();
  });
});
