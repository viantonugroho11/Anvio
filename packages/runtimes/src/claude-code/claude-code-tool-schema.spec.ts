import { describe, expect, it } from 'vitest';
import type { RuntimeToolPort } from '@anvio/core';
import { createAnvioMcpServer } from './claude-code-tool-bridge.js';

/** The schema as the SDK's in-process MCP server advertises it to the model. */
async function advertised(inputSchema: Record<string, unknown>) {
  const port = {
    listTools: () => ['t'],
    getToolInstructions: () => '',
    getModelToolDefinitions: () => [{ name: 't', description: 'd', inputSchema }],
    call: async () => ({ name: 't', output: null, status: 'completed' as const }),
  } satisfies RuntimeToolPort;
  const config = createAnvioMcpServer(port, { sessionId: 's', agentId: 'a' });
  const { server } = (config as unknown as { instance: { server: unknown } }).instance;
  const handlers = (
    server as {
      _requestHandlers: Map<
        string,
        (request: unknown, extra: unknown) => Promise<{ tools: { inputSchema: unknown }[] }>
      >;
    }
  )._requestHandlers;
  const reply = await handlers.get('tools/list')!({ method: 'tools/list', params: {} }, {});
  return reply.tools[0]!.inputSchema as {
    properties: Record<string, unknown>;
    required?: string[];
  };
}

describe('tool schemas advertised by the Claude Code bridge', () => {
  it('keeps nested items, enums and descriptions', async () => {
    const properties = {
      executions: {
        type: 'array',
        description: 'Tools to run',
        items: {
          type: 'object',
          required: ['tool'],
          properties: { tool: { type: 'string' }, id: { type: 'string' } },
        },
      },
      mode: { type: 'string', enum: ['fast', 'safe'], description: 'How to run' },
    };
    const schema = await advertised({ type: 'object', required: ['executions'], properties });

    expect(schema.properties).toEqual(properties);
    expect(schema.required).toEqual(['executions']);
  });

  it('inlines local $refs, whose definitions do not survive the conversion', async () => {
    const schema = await advertised({
      type: 'object',
      $defs: { Call: { type: 'object', properties: { tool: { type: 'string' } } } },
      properties: {
        one: { $ref: '#/$defs/Call', description: 'A call' },
        many: { type: 'array', items: { $ref: '#/$defs/Call' } },
      },
    });

    const call = { type: 'object', properties: { tool: { type: 'string' } } };
    expect(schema.properties.one).toMatchObject({ ...call, description: 'A call' });
    expect(schema.properties.many).toEqual({ type: 'array', items: call });
  });

  it('cuts recursive and unresolvable $refs to a permissive schema', async () => {
    const schema = await advertised({
      type: 'object',
      $defs: {
        Node: { type: 'object', properties: { child: { $ref: '#/$defs/Node' } } },
      },
      properties: {
        tree: { type: 'array', items: { $ref: '#/$defs/Node' } },
        gone: { type: 'array', items: { $ref: '#/$defs/Missing' } },
      },
    });

    expect(schema.properties.tree).toEqual({
      type: 'array',
      items: { type: 'object', properties: { child: {} } },
    });
    expect(schema.properties.gone).toEqual({ type: 'array', items: {} });
  });
});
