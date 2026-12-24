import { describe, expect, it, vi } from 'vitest';
import type { BuiltinToolCall, ModelToolDefinition, RuntimeToolPort } from '@anvio/core';
import type { McpBridge } from './mcp-bridge.js';
import { createMcpFirstCallGate } from './mcp-first-call-gate.js';
import { McpToolPort } from './mcp-tool-port.js';
import { createMcpToolSearchPort, type McpToolSearchMode } from './mcp-tool-search.js';

const definition = (name: string, description: string, required: string[] = []) =>
  ({
    name: `anvio_mcp__${name}`,
    description,
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries(required.map((key) => [key, { type: 'string' }])),
      required,
    },
  }) as ModelToolDefinition;

const catalog = [
  definition('github__create_issue', 'Open a ticket in a repository', ['title']),
  definition('github__listPullRequests', 'List open changes'),
  definition('calendar__create_event', 'Schedule a meeting'),
];

function setup(mode: McpToolSearchMode, thresholdTokens = 10_000) {
  const inner = {
    listTools: () => ['anvio_tools__read'],
    getToolInstructions: () => 'builtin',
    getModelToolDefinitions: () => [],
    call: vi.fn(async (call: BuiltinToolCall) => ({
      name: call.name,
      status: 'completed' as const,
      output: 'builtin',
    })),
  } as unknown as RuntimeToolPort;
  const callTool = vi.fn(async () => ({ status: 'completed' as const, output: 'done' }));
  const mcp = new McpToolPort(inner, {
    mcpBridge: { callTool } as unknown as McpBridge,
    gate: createMcpFirstCallGate({ enabled: true }),
    toolSearch: { mode, thresholdTokens },
  });
  mcp.setCatalog({ names: catalog.map((t) => t.name), definitions: catalog });
  const port = createMcpToolSearchPort(mcp, mcp);
  const call = (name: string, args: Record<string, unknown>) =>
    port.call({ name, arguments: args }, { sessionId: 's1', agentId: 'a1', userId: 'u1' });
  return { port, mcp, inner, callTool, call };
}

describe('MCP tool search', () => {
  it('replaces the MCP tools only when they are large, or when told to', () => {
    const visible = (mode: McpToolSearchMode, threshold?: number) =>
      setup(mode, threshold).port.getModelToolDefinitions!().map((t) => t.name);
    const all = catalog.map((t) => t.name);
    const search = ['anvio_mcp_search', 'anvio_mcp_describe', 'anvio_mcp_call'];
    expect(visible('auto')).toEqual(all);
    expect(visible('auto', 20)).toEqual(search);
    expect(visible('on')).toEqual(search);
    expect(visible('off', 20)).toEqual(all);
  });

  it('names every server and tool in the search description', () => {
    const [search] = setup('on').port.getModelToolDefinitions!();
    expect(search!.description).toContain('- github (2 tools): anvio_mcp__github__create_issue');
    expect(search!.description).toContain('- calendar (1 tools)');
  });

  it('finds tools by name, camelCase part and description', async () => {
    const { call } = setup('on');
    const find = async (query: string) =>
      (
        (await call('anvio_mcp_search', { query })).output as { tools: Array<{ name: string }> }
      ).tools.map((t) => t.name.replace('anvio_mcp__', ''));
    expect((await find('create issue'))[0]).toBe('github__create_issue');
    expect((await find('pull requests'))[0]).toBe('github__listPullRequests');
    expect(await find('meeting')).toEqual(['calendar__create_event']);
    expect(await find('zebra')).toEqual([]);
  });

  it('describes known tools and names the unknown ones', async () => {
    const { call } = setup('on');
    const result = await call('anvio_mcp_describe', { names: [catalog[0]!.name, 'nope'] });
    expect(result.output).toEqual({ tools: [catalog[0]], unknown: ['nope'] });
  });

  it('asks for approval of the tool that is called', async () => {
    const { call, callTool } = setup('on');
    const args = { name: catalog[0]!.name, arguments: { title: 'x' } };
    const pending = await call('anvio_mcp_call', args);
    expect(pending).toMatchObject({ status: 'pending_approval', name: catalog[0]!.name });
    expect(callTool).not.toHaveBeenCalled();
  });

  it('accepts arguments sent as a JSON string, and answers missing ones with the schema', async () => {
    const { call } = setup('on');
    const name = catalog[0]!.name;
    expect((await call('anvio_mcp_call', { name, arguments: '{"title":"x"}' })).status).toBe(
      'pending_approval',
    );
    const missing = await call('anvio_mcp_call', { name, arguments: {} });
    expect(missing.status).toBe('failed');
    expect(missing.error).toContain('Missing arguments');
    expect(missing.error).toContain('"title"');
  });

  it('cannot reach a tool outside the MCP catalog', async () => {
    const { call, inner, callTool } = setup('on');
    for (const name of ['anvio_tools__shell', 'anvio_mcp__github__delete_repo', 'anvio_mcp_call']) {
      expect((await call('anvio_mcp_call', { name, arguments: {} })).status).toBe('failed');
    }
    expect(inner.call).not.toHaveBeenCalled();
    expect(callTool).not.toHaveBeenCalled();
  });
});
