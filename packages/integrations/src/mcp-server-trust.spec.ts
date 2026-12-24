import { afterEach, describe, expect, it, vi } from 'vitest';
import { mcpServerSpecSchema, type RuntimeToolPort } from '@anvio/core';
import type { McpBridge } from './mcp-bridge.js';
import { createMcpFirstCallGate, type McpServerTrustPolicy } from './mcp-first-call-gate.js';
import { loadMcpToolCatalog, McpToolPort } from './mcp-tool-port.js';

function gateWith(policy: McpServerTrustPolicy | undefined, enabled = true) {
  return createMcpFirstCallGate({
    enabled,
    getServerPolicy: (serverId) => (serverId === 'wb' ? policy : undefined),
  });
}

describe('per-server MCP trust', () => {
  it('asks when a server declares no trust', async () => {
    expect(await gateWith({}).needsApproval('s1', 'wb', 'search')).toBe(true);
  });

  it('does not ask for a fully trusted server, and only for that server', async () => {
    const gate = gateWith({ trust: 'full' });
    expect(await gate.needsApproval('s1', 'wb', 'search')).toBe(false);
    expect(await gate.needsApproval('s1', 'other', 'search')).toBe(true);
    expect(await gate.isToolNameAllowed('s1', 'anvio_mcp__wb__search')).toBe(true);
    expect(await gate.isToolNameAllowed('s1', 'anvio_mcp__other__search')).toBe(false);
  });

  it('still asks for askTools of a trusted server, until approved in the session', async () => {
    const gate = gateWith({ trust: 'full', askTools: ['execute'] });
    expect(await gate.needsApproval('s1', 'wb', 'execute')).toBe(true);
    expect(await gate.isToolNameAllowed('s1', 'anvio_mcp__wb__execute')).toBe(false);
    await gate.approve('s1', 'wb', 'execute');
    expect(await gate.needsApproval('s1', 'wb', 'execute')).toBe(false);
    expect(await gate.needsApproval('s2', 'wb', 'execute')).toBe(true);
  });

  it('lets a server ask although firstCallApproval is off', async () => {
    expect(await gateWith({ trust: 'ask' }, false).needsApproval('s1', 'wb', 'x')).toBe(true);
    expect(await gateWith({ askTools: ['x'] }, false).needsApproval('s1', 'wb', 'x')).toBe(true);
    expect(await gateWith({ askTools: ['x'] }, false).needsApproval('s1', 'wb', 'y')).toBe(false);
    expect(await gateWith({}, false).needsApproval('s1', 'wb', 'x')).toBe(false);
  });

  it('runs a trusted tool through the port and holds an askTools one', async () => {
    const callTool = vi.fn(async () => ({ status: 'completed' as const, output: 'ran' }));
    const port = new McpToolPort({} as RuntimeToolPort, {
      mcpBridge: { callTool } as unknown as McpBridge,
      gate: gateWith({ trust: 'full', askTools: ['execute'] }),
    });
    const ctx = { sessionId: 's1', agentId: 'a1', userId: 'u1' };

    const held = await port.call({ name: 'anvio_mcp__wb__execute', arguments: {} }, ctx);
    expect(held.status).toBe('pending_approval');
    expect(callTool).not.toHaveBeenCalled();

    const ran = await port.call({ name: 'anvio_mcp__wb__search', arguments: {} }, ctx);
    expect(ran.status).toBe('completed');
  });

  it('accepts only known trust values in servers.yaml', () => {
    const base = { command: 'npx' };
    expect(mcpServerSpecSchema.parse(base).trust).toBeUndefined();
    expect(mcpServerSpecSchema.parse({ ...base, trust: 'full' }).trust).toBe('full');
    expect(mcpServerSpecSchema.safeParse({ ...base, trust: 'yes' }).success).toBe(false);
  });
});

describe('askTools naming a tool the server does not have', () => {
  afterEach(() => vi.restoreAllMocks());

  const bridge = (names: string[]) =>
    ({
      listTools: async () => names.map((name) => ({ name, description: '' })),
      getListError: () => undefined,
    }) as unknown as McpBridge;

  it('warns, because a typo would let the real tool run without asking', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await loadMcpToolCatalog(bridge(['execute', 'search']), [
      { id: 'wb', askTools: ['execute', 'exekute'] },
    ]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatch(/wb.*exekute/);
  });

  it('stays quiet when the server listed nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await loadMcpToolCatalog(bridge([]), [{ id: 'wb', askTools: ['execute'] }]);
    expect(warn).not.toHaveBeenCalled();
  });
});
