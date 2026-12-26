import { describe, expect, it, vi } from 'vitest';
import type { RuntimeToolPort, RuntimeToolContext } from '@anvio/core';
import { McpToolPort } from './mcp-tool-port.js';
import { createMcpFirstCallGate } from './mcp-first-call-gate.js';
import type { McpBridge } from './mcp-bridge.js';

function makeInnerPort(): RuntimeToolPort {
  return {
    listTools: () => ['builtin:noop'],
    getToolInstructions: () => 'builtin instructions',
    getModelToolDefinitions: () => [],
    call: vi.fn(async (call) => ({
      name: call.name,
      output: 'inner ran',
      status: 'completed' as const,
    })),
  };
}

function makeBridge(): McpBridge {
  return {
    listTools: async () => [],
    callTool: vi.fn(async ({ toolName }) => ({
      status: 'completed' as const,
      output: `bridge ran ${toolName}`,
    })),
  } as unknown as McpBridge;
}

const ctx: RuntimeToolContext = {
  sessionId: 's1',
  agentId: 'a1',
  userId: 'u1',
};

describe('McpToolPort × McpFirstCallGate', () => {
  it('delegates non-MCP tool calls to inner port', async () => {
    const inner = makeInnerPort();
    const gate = createMcpFirstCallGate({ enabled: true });
    const port = new McpToolPort(inner, { mcpBridge: makeBridge(), gate });

    const res = await port.call({ name: 'builtin:noop', arguments: {} }, ctx);
    expect(res.status).toBe('completed');
    expect(res.output).toBe('inner ran');
  });

  it('returns pending_approval on first MCP call when gate enabled', async () => {
    const gate = createMcpFirstCallGate({ enabled: true });
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: makeBridge(), gate });

    const res = await port.call(
      { name: 'anvio_mcp__github__search_code', arguments: { q: 'x' } },
      ctx,
    );
    expect(res.status).toBe('pending_approval');
    expect(res.approvalRequestId).toBeTruthy();
    const output = res.output as { serverId: string; toolName: string };
    expect(output.serverId).toBe('github');
    expect(output.toolName).toBe('search_code');
  });

  it('reports calls that ran, and keeps their result when the observer fails', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const bridge = makeBridge();
    const gate = createMcpFirstCallGate({ enabled: true });
    const onToolCompleted = vi.fn().mockRejectedValue(new Error('observer broke'));
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: bridge, gate, onToolCompleted });
    const call = { name: 'anvio_mcp__github__search_code', arguments: { q: 'x' } };

    expect((await port.call(call, ctx)).status).toBe('pending_approval');
    await gate.approve('s1', 'github', 'search_code');
    vi.mocked(bridge.callTool).mockResolvedValueOnce({ status: 'failed', output: null } as never);
    expect((await port.call(call, ctx)).status).toBe('failed');
    expect(onToolCompleted).not.toHaveBeenCalled();

    const result = await port.call(call, ctx);
    expect(result).toMatchObject({ status: 'completed', output: 'bridge ran search_code' });
    expect(onToolCompleted).toHaveBeenCalledExactlyOnceWith(ctx, call, result);
  });

  it('passes through after approval', async () => {
    const bridge = makeBridge();
    const gate = createMcpFirstCallGate({ enabled: true });
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: bridge, gate });

    await gate.approve('s1', 'github', 'search_code');
    const res = await port.call(
      { name: 'anvio_mcp__github__search_code', arguments: { q: 'x' } },
      ctx,
    );
    expect(res.status).toBe('completed');
    expect(res.output).toBe('bridge ran search_code');
    expect(bridge.callTool).toHaveBeenCalledOnce();
  });

  it('bypasses gate entirely when disabled', async () => {
    const gate = createMcpFirstCallGate({ enabled: false });
    const bridge = makeBridge();
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: bridge, gate });

    const res = await port.call({ name: 'anvio_mcp__github__search_code', arguments: {} }, ctx);
    expect(res.status).toBe('completed');
    expect(bridge.callTool).toHaveBeenCalledOnce();
  });

  it('per-session isolation — approving in s1 does not approve s2', async () => {
    const gate = createMcpFirstCallGate({ enabled: true });
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: makeBridge(), gate });

    await gate.approve('s1', 'github', 'search_code');
    const res = await port.call(
      { name: 'anvio_mcp__github__search_code', arguments: {} },
      { ...ctx, sessionId: 's2' },
    );
    expect(res.status).toBe('pending_approval');
  });

  it('covers the server — except askTools, and other servers', async () => {
    const gate = createMcpFirstCallGate({
      enabled: true,
      getServerPolicy: () => ({ askTools: ['delete_repo'] }),
    });
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: makeBridge(), gate });

    await gate.approve('s1', 'github', 'search_code');
    const status = async (name: string) => (await port.call({ name, arguments: {} }, ctx)).status;
    expect(await status('anvio_mcp__github__create_issue')).toBe('completed');
    expect(await status('anvio_mcp__github__delete_repo')).toBe('pending_approval');
    expect(await status('anvio_mcp__gitlab__create_issue')).toBe('pending_approval');
  });

  it('fails cleanly on malformed MCP tool name', async () => {
    const gate = createMcpFirstCallGate({ enabled: true });
    const port = new McpToolPort(makeInnerPort(), { mcpBridge: makeBridge(), gate });

    const res = await port.call({ name: 'anvio_mcp__bad', arguments: {} }, ctx);
    expect(res.status).toBe('failed');
    expect(res.error).toBe('Invalid MCP tool name');
  });

  it('appends MCP tools to listTools and getModelToolDefinitions', () => {
    const port = new McpToolPort(makeInnerPort(), {
      mcpBridge: makeBridge(),
      gate: createMcpFirstCallGate(),
      mcpToolNames: ['anvio_mcp__github__search_code'],
      mcpToolDefinitions: [
        {
          name: 'anvio_mcp__github__search_code',
          description: 'Search',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    });
    expect(port.listTools()).toContain('anvio_mcp__github__search_code');
    expect(port.getModelToolDefinitions()).toHaveLength(1);
  });

  it('adds MCP first-use note to tool instructions when tools present', () => {
    const port = new McpToolPort(makeInnerPort(), {
      mcpBridge: makeBridge(),
      gate: createMcpFirstCallGate(),
      mcpToolNames: ['anvio_mcp__github__search_code'],
      mcpToolDefinitions: [
        {
          name: 'anvio_mcp__github__search_code',
          description: 'Search',
          inputSchema: {},
        },
      ],
    });
    const instr = port.getToolInstructions();
    expect(instr).toContain('MCP tools');
    expect(instr).toContain('First use');
    expect(instr).toContain('anvio_mcp__github__search_code');
  });
});

describe('McpToolPort.setCatalog (ADR-0036)', () => {
  it('exposes tools added after construction', () => {
    const port = new McpToolPort(makeInnerPort(), {
      mcpBridge: makeBridge(),
      gate: createMcpFirstCallGate({ enabled: false }),
    });
    expect(port.listTools()).toEqual(['builtin:noop']);

    port.setCatalog({
      names: ['anvio_mcp__fs__read'],
      definitions: [{ name: 'anvio_mcp__fs__read', description: 'read', inputSchema: {} }],
    });

    expect(port.listTools()).toEqual(['builtin:noop', 'anvio_mcp__fs__read']);
    expect(port.getModelToolDefinitions().map((d) => d.name)).toEqual(['anvio_mcp__fs__read']);
    expect(port.getToolInstructions()).toContain('anvio_mcp__fs__read');
  });
});
