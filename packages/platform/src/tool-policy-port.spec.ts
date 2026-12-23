import { describe, expect, it, vi } from 'vitest';
import { agentToolPolicy, type RuntimeToolPort } from '@anvio/core';
import { createPolicyEnforcingToolPort } from './tool-policy-port.js';

function innerPort() {
  const call = vi.fn(async (c: { name: string }) => ({
    name: c.name,
    output: 'ran',
    status: 'completed' as const,
  }));
  const port: RuntimeToolPort = {
    listTools: () => [],
    getToolInstructions: () => '',
    call,
  };
  return { port, call };
}

const ctx = { sessionId: 's', agentId: 'writer' };

describe('createPolicyEnforcingToolPort (T-006)', () => {
  it('passes every call through when the agent declares no tools', async () => {
    const { port, call } = innerPort();
    const wrapped = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy([]),
    });
    const result = await wrapped.call({ name: 'anvio_tools__shell', arguments: {} }, ctx);
    expect(result.status).toBe('completed');
    expect(call).toHaveBeenCalledOnce();
  });

  it('allows listed tools by short or full name and globs', async () => {
    const { port } = innerPort();
    const wrapped = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy(['read_file', 'anvio_mcp__github__*']),
    });
    for (const name of ['anvio_tools__read_file', 'anvio_mcp__github__list_issues']) {
      expect((await wrapped.call({ name, arguments: {} }, ctx)).status).toBe('completed');
    }
  });

  it('denies a tool outside the allow-list without running it', async () => {
    const { port, call } = innerPort();
    const wrapped = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy(['read_file']),
    });
    const result = await wrapped.call({ name: 'anvio_tools__shell', arguments: {} }, ctx);
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/not in the tools allow-list of agent writer/);
    expect(call).not.toHaveBeenCalled();
  });

  it('never blocks channel output tools', async () => {
    const { port, call } = innerPort();
    const resolve = vi.fn(async () => agentToolPolicy(['read_file']));
    const wrapped = createPolicyEnforcingToolPort(port, { resolve });
    const result = await wrapped.call({ name: 'anvio_channel__reply', arguments: {} }, ctx);
    expect(result.status).toBe('completed');
    expect(call).toHaveBeenCalledOnce();
    expect(resolve).not.toHaveBeenCalled();
  });

  it('applies the policy to send_file, which moves files off the machine', async () => {
    const { port, call } = innerPort();
    const send = { name: 'anvio_channel__send_file', arguments: { path: 'report.md' } };

    const unlisted = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy(['read_file']),
    });
    expect((await unlisted.call(send, ctx)).error).toMatch(/not in the tools allow-list/);

    const needsApproval = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy([], ['external-write']),
    });
    expect((await needsApproval.call(send, ctx)).status).toBe('pending_approval');
    expect(call).not.toHaveBeenCalled();

    const otherEffect = createPolicyEnforcingToolPort(port, {
      resolve: async () => agentToolPolicy([], ['destructive']),
    });
    expect((await otherEffect.call(send, ctx)).status).toBe('completed');
  });

  it('denied patterns win over allowed', async () => {
    const { port } = innerPort();
    const wrapped = createPolicyEnforcingToolPort(port, {
      resolve: async () => ({
        allowed: ['*'],
        denied: ['shell'],
        requireApproval: [],
        argumentOverrides: {},
      }),
    });
    const result = await wrapped.call({ name: 'anvio_tools__shell', arguments: {} }, ctx);
    expect(result.error).toMatch(/blocked by the tool policy/);
  });
});
