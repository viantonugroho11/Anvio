import { describe, expect, it, vi } from 'vitest';
import { createMcpFirstCallGate } from '@anvio/integrations';
import { createRuntimeApprovalPort } from './runtime-approval-port.js';

const MCP_TOOL = 'mcp__anvio__anvio_mcp__workbench__list_integrations';

function setup(answer: boolean, enabled = true) {
  const ask = vi.fn(async () => answer);
  const mcpGate = createMcpFirstCallGate({ enabled });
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
  return { ask, mcpGate, request };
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

  it('asks every time for tools outside the MCP catalog, whatever the setting', async () => {
    const { ask, request } = setup(true, false);
    await request('Bash');
    await request('Bash');
    await request('mcp__other__anvio_mcp__x__y');
    expect(ask).toHaveBeenCalledTimes(3);
  });
});
