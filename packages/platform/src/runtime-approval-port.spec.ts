import { describe, expect, it, vi } from 'vitest';
import { createMcpFirstCallGate } from '@anvio/integrations';
import { createRuntimeApprovalPort } from './runtime-approval-port.js';

const MCP_TOOL = 'mcp__anvio__anvio_mcp__workbench__list_integrations';

function setup(answer: boolean, enabled = true) {
  const ask = vi.fn(async (..._args: unknown[]) => answer);
  const mcpGate = createMcpFirstCallGate({
    enabled,
    getServerPolicy: () => ({ askTools: ['delete'] }),
  });
  const port = createRuntimeApprovalPort({ requestApprovalAndWait: ask, mcpGate });
  const request = (toolName: string, sessionId = 's1') =>
    port.requestApproval({
      sessionId,
      agentId: 'assistant',
      userId: 'telegram:1',
      channel: 'telegram',
      toolName,
      summary: `Run ${toolName}`,
      input: {},
    });
  return { ask, mcpGate, port, request };
}

describe('createRuntimeApprovalPort', () => {
  it('lets one approval settle the first-call gate too, for that session only', async () => {
    const { ask, mcpGate, request } = setup(true);

    expect(await request(MCP_TOOL)).toEqual({ approved: true, reason: undefined });
    expect(await mcpGate.isApproved('s1', 'workbench', 'list_integrations')).toBe(true);

    expect((await request(MCP_TOOL)).approved).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);

    await request(MCP_TOOL, 's2');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('grants nothing when the human refuses', async () => {
    const { mcpGate, request } = setup(false);
    expect((await request(MCP_TOOL)).approved).toBe(false);
    expect(await mcpGate.isApproved('s1', 'workbench', 'list_integrations')).toBe(false);
  });

  it('does not ask for MCP tools when firstCallApproval is off', async () => {
    const { ask, request } = setup(false, false);
    expect((await request(MCP_TOOL)).approved).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('decides anvio_mcp_call by the tool it names, and lets a search through', async () => {
    const { ask, mcpGate, port } = setup(true);
    const request = (toolName: string, input: Record<string, unknown>) =>
      port.requestApproval({
        sessionId: 's1',
        agentId: 'assistant',
        userId: 'telegram:1',
        channel: 'telegram',
        toolName: `mcp__anvio__${toolName}`,
        summary: `Run ${toolName}`,
        input,
      });
    expect((await request('anvio_mcp_search', { query: 'x' })).approved).toBe(true);
    expect(ask).not.toHaveBeenCalled();

    const call = { name: 'anvio_mcp__workbench__execute', arguments: { a: 1 } };
    await request('anvio_mcp_call', call);
    await request('anvio_mcp_call', call);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(
      's1',
      'telegram',
      'Run anvio_mcp__workbench__execute',
      'mcp__anvio__anvio_mcp__workbench__execute',
      { a: 1 },
      'Approving allows every workbench tool until a new session starts.',
    );
    expect(await mcpGate.isApproved('s1', 'workbench', 'execute')).toBe(true);

    // The approval covers the server, except for a tool in `askTools`.
    await request('anvio_mcp_call', { ...call, name: 'anvio_mcp__workbench__search' });
    expect(ask).toHaveBeenCalledTimes(1);
    const remove = { ...call, name: 'anvio_mcp__workbench__delete' };
    await request('anvio_mcp_call', remove);
    await request('anvio_mcp_call', remove);
    expect(ask).toHaveBeenCalledTimes(2);
    // Not an MCP tool: never settled by an MCP approval.
    await request('anvio_mcp_call', { name: 'anvio_tools__shell', arguments: {} });
    await request('anvio_mcp_call', { name: 'anvio_tools__shell', arguments: {} });
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it("asks once per session for each of the vendor's own tools, whatever the setting", async () => {
    const { ask, request } = setup(true, false);
    await request('WebSearch');
    await request('WebSearch');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]?.at(-1)).toBe(
      'Approving allows every WebSearch call until a new session starts.',
    );
    await request('Bash');
    expect(ask).toHaveBeenCalledTimes(2);
    await request('mcp__other__read');
    await request('mcp__other__write');
    expect(ask).toHaveBeenCalledTimes(3);
    await request('WebSearch', 's2');
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it('asks again after a refusal', async () => {
    const { ask, request } = setup(false);
    await request('Bash');
    await request('Bash');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks one question for calls made side by side', async () => {
    const { ask, request } = setup(true);
    const all = await Promise.all([request('WebSearch'), request('WebSearch'), request('Bash')]);
    expect(all.every((r) => r.approved)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
