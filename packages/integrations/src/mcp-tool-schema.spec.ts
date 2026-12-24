import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntegrationRegistry } from './integration-registry.js';
import { createMcpBridge, McpHttpClient } from './mcp-bridge.js';
import { loadMcpToolCatalog } from './mcp-tool-port.js';

const registry = {
  get: async () => ({
    id: 'workbench',
    enabled: true,
    server: { transport: 'http', url: 'http://127.0.0.1:1/mcp' },
  }),
} as unknown as IntegrationRegistry;

async function schemaFor(inputSchema?: Record<string, unknown>) {
  vi.spyOn(McpHttpClient.prototype, 'start').mockResolvedValue();
  vi.spyOn(McpHttpClient.prototype, 'listTools').mockResolvedValue([
    { name: 'search_tools', description: 'Search tools', inputSchema },
  ]);
  const catalog = await loadMcpToolCatalog(createMcpBridge(registry), [{ id: 'workbench' }]);
  return catalog.definitions[0]!.inputSchema;
}

describe('MCP tool input schemas reach the model catalog', () => {
  beforeEach(() => vi.stubEnv('ANVIO_MCP_STUB', ''));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps the properties and required fields the server advertised', async () => {
    const schema = {
      type: 'object',
      properties: { query: { type: 'string', description: 'What to find' } },
      required: ['query'],
    };
    expect(await schemaFor(schema)).toEqual(schema);
  });

  it('falls back to a permissive object when the server sends no schema', async () => {
    expect(await schemaFor()).toEqual({
      type: 'object',
      properties: {},
      additionalProperties: true,
    });
  });

  it('fills in the object shape providers insist on', async () => {
    expect(await schemaFor({ type: 'object' })).toEqual({ type: 'object', properties: {} });
  });

  it('drops root combinators, which model APIs reject for the whole request', async () => {
    const properties = { id: { type: 'string' }, name: { type: 'string' } };
    expect(
      await schemaFor({
        type: 'object',
        properties,
        anyOf: [{ required: ['id'] }, { required: ['name'] }],
      }),
    ).toEqual({ type: 'object', properties });
  });
});
