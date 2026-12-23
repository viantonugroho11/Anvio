import { describe, expect, it, vi } from 'vitest';
import { agentToolPolicy, type RuntimeToolPort } from '@anvio/core';
import { ToolApprovalGate } from './tool-approval-gate.js';
import { createPolicyEnforcingToolPort } from './tool-policy-port.js';

const remove = (path: string) => ({
  name: 'anvio_tools__file_delete',
  arguments: { path, force: true },
});

describe('ToolApprovalGate (T-006)', () => {
  function setup() {
    const gate = new ToolApprovalGate();
    const run = vi.fn(async (c: { name: string }) => ({
      name: c.name,
      output: 'ran',
      status: 'completed' as const,
    }));
    const inner: RuntimeToolPort = {
      listTools: () => [],
      getToolInstructions: () => '',
      call: run,
    };
    const port = createPolicyEnforcingToolPort(
      inner,
      { resolve: async () => agentToolPolicy([], ['destructive']) },
      gate,
    );
    const call = (c: ReturnType<typeof remove>, sessionId = 's1') =>
      port.call(c, { sessionId, agentId: 'a' });
    return { gate, run, call };
  }

  it('pauses a matching call and runs others', async () => {
    const { run, call } = setup();
    const paused = await call(remove('a.txt'));
    expect(paused.status).toBe('pending_approval');
    expect(paused.output).toMatchObject({
      summary: 'Run file_delete {"force":true,"path":"a.txt"}',
    });
    expect(run).not.toHaveBeenCalled();
    const read = { name: 'anvio_tools__file_read', arguments: { path: 'a.txt', force: true } };
    expect((await call(read)).status).toBe('completed');
  });

  it('an approval runs the same call once, whatever the key order', async () => {
    const { gate, call } = setup();
    gate.decide((await call(remove('a.txt'))).approvalRequestId!, true);
    const reordered = {
      name: 'anvio_tools__file_delete',
      arguments: { force: true, path: 'a.txt' },
    };
    expect((await call(reordered)).status).toBe('completed');
    expect((await call(remove('a.txt'))).status).toBe('pending_approval');
  });

  it('an approval does not cover other arguments or another session', async () => {
    const { gate, call, run } = setup();
    gate.decide((await call(remove('a.txt'))).approvalRequestId!, true);
    expect((await call(remove('a.txt'), 's2')).status).toBe('pending_approval');
    expect((await call(remove('b.txt'))).status).toBe('pending_approval');
    // Asking for something else dropped the unused approval.
    expect((await call(remove('a.txt'))).status).toBe('pending_approval');
    expect(run).not.toHaveBeenCalled();
  });

  it('a rejected request cannot be approved afterwards', async () => {
    const { gate, call } = setup();
    const id = (await call(remove('a.txt'))).approvalRequestId!;
    gate.decide(id, false);
    gate.decide(id, true);
    expect((await call(remove('a.txt'))).status).toBe('pending_approval');
  });
});
