import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeToolPort } from '@anvio/core';
import type { McpBridge } from './mcp-bridge.js';
import { McpCatalogSync } from './mcp-catalog-sync.js';
import { createMcpFirstCallGate } from './mcp-first-call-gate.js';
import { McpToolPort } from './mcp-tool-port.js';

function setup() {
  const tools: Record<string, string[]> = { one: ['a', 'b'], two: ['c'], three: ['d'] };
  const failing = new Set<string>();
  const bridge = {
    listTools: vi.fn(async (id: string) =>
      failing.has(id) ? [] : tools[id]!.map((name) => ({ name, serverId: id, description: name })),
    ),
    getListError: (id: string) => (failing.has(id) ? 'down' : undefined),
  } as unknown as McpBridge;
  const inner = {
    listTools: () => [],
    getToolInstructions: () => '',
    call: vi.fn(),
  } as unknown as RuntimeToolPort;
  const port = new McpToolPort(inner, {
    mcpBridge: bridge,
    gate: createMcpFirstCallGate({ enabled: false }),
  });
  const sync = new McpCatalogSync({
    bridge,
    port,
    listServers: async () => Object.keys(tools).map((id) => ({ id })),
    debounceMs: 100,
    retryBaseMs: 1_000,
  });
  const names = () => port.listTools().map((name) => name.replace('anvio_mcp__', ''));
  return { tools, failing, bridge, sync, names };
}

describe('McpCatalogSync', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('reloads only the server that changed, in place, once per burst', async () => {
    const { tools, bridge, sync, names } = setup();
    await sync.loadAll();
    tools.two = ['c2', 'c3'];
    vi.mocked(bridge.listTools).mockClear();
    bridge.onToolsChanged!('two');
    bridge.onToolsChanged!('two');
    await vi.advanceTimersByTimeAsync(100);
    expect(names()).toEqual(['one__a', 'one__b', 'two__c2', 'two__c3', 'three__d']);
    expect(bridge.listTools).toHaveBeenCalledTimes(1);
    sync.stop();
  });

  it('adds a server that was down at boot once it answers', async () => {
    const { failing, sync, names } = setup();
    failing.add('two');
    await sync.loadAll();
    expect(names()).toEqual(['one__a', 'one__b', 'three__d']);
    await vi.advanceTimersByTimeAsync(1_000);
    failing.clear();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(names()).toContain('two__c');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the tools of a server that fails to reload', async () => {
    const { failing, bridge, sync, names } = setup();
    await sync.loadAll();
    failing.add('one');
    bridge.onToolsChanged!('one');
    await vi.advanceTimersByTimeAsync(100);
    expect(names()).toContain('one__a');
    sync.stop();
  });

  it('does nothing after stop', async () => {
    const { failing, bridge, sync } = setup();
    failing.add('one');
    await sync.loadAll();
    sync.stop();
    bridge.onToolsChanged!('two');
    expect(vi.getTimerCount()).toBe(0);
  });
});
