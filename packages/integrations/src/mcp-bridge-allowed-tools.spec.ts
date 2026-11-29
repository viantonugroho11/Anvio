import { describe, expect, it } from 'vitest';
import { createMcpBridge } from './mcp-bridge.js';
import type { IntegrationRegistry } from './integration-registry.js';

/** Direct bridge calls (blueprints, workflows) must honour allowedTools too (T-006). */
describe('McpBridge allowedTools', () => {
  it('refuses a tool outside the server allow-list before reaching the server', async () => {
    const registry = {
      get: async () => ({
        id: 'gh',
        enabled: true,
        server: { allowedTools: ['list_issues'] },
      }),
    } as unknown as IntegrationRegistry;
    const result = await createMcpBridge(registry).callTool({
      serverId: 'gh',
      toolName: 'delete_repo',
      arguments: {},
    });
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/not in allowedTools for MCP server gh/);
  });
});
