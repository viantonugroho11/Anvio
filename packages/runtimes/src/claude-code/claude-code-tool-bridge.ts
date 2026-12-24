import { createSdkMcpServer, tool, type McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { ModelToolDefinition, RuntimeToolContext, RuntimeToolPort } from '@anvio/core';

/**
 * Name of the in-process MCP server the harness/tool-gateway surface is
 * exposed through. The SDK namespaces every tool it serves, so a tool
 * called `anvio_channel__reply` reaches the model as
 * `mcp__anvio__anvio_channel__reply` — instructions have to use that form
 * or the model calls a name that does not exist (issue #69).
 */
export const ANVIO_MCP_SERVER_NAME = 'anvio';

export function mcpToolName(toolName: string): string {
  return `mcp__${ANVIO_MCP_SERVER_NAME}__${toolName}`;
}

type ZodRawShape = Record<string, z.ZodTypeAny>;

/** Bounds the output of schemas whose definitions reference each other many times. */
const MAX_REF_EXPANSIONS = 200;

function lookupPointer(root: unknown, ref: string): unknown {
  let node = root;
  for (const part of ref.slice(2).split('/')) {
    if (!node || typeof node !== 'object') return undefined;
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/**
 * Replace local `$ref`s with what they point to: only `properties` reaches the
 * SDK, so root `$defs` are lost and a kept reference would dangle. Recursive or
 * unresolvable references become `{}` (anything); the MCP server still validates.
 */
function createRefInliner(root: Record<string, unknown>): (node: unknown) => unknown {
  let budget = MAX_REF_EXPANSIONS;
  const inline = (node: unknown, open: readonly string[]): unknown => {
    if (Array.isArray(node)) return node.map((item) => inline(item, open));
    if (!node || typeof node !== 'object') return node;

    const { $ref: ref, ...rest } = node as Record<string, unknown>;
    if (typeof ref !== 'string') {
      return Object.fromEntries(
        Object.entries(node).map(([key, value]) => [key, inline(value, open)]),
      );
    }
    const siblings = inline(rest, open) as Record<string, unknown>;
    if (!ref.startsWith('#/') || open.includes(ref) || budget <= 0) return siblings;
    budget -= 1;
    const target = inline(lookupPointer(root, ref), [...open, ref]);
    return target && typeof target === 'object' ? { ...target, ...siblings } : siblings;
  };
  return (node) => inline(node, []);
}

function leafSchema(property: unknown): z.ZodTypeAny {
  const type =
    property && typeof property === 'object' && 'type' in property
      ? (property as { type?: unknown }).type
      : undefined;
  switch (type) {
    case 'string':
      return z.string();
    case 'number':
    case 'integer':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'array':
      return z.array(z.unknown());
    case 'object':
      return z.record(z.string(), z.unknown());
    default:
      return z.unknown();
  }
}

/** Zod treats an `id` in metadata as a globally unique schema name. */
function withoutId(schema: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, ...rest } = schema;
  return rest;
}

/**
 * The tool gateway describes arguments as JSON Schema; the SDK's `tool()`
 * wants a Zod raw shape. Only the top level is validated here — nested shapes
 * use permissive types, since the real checks live behind the gateway. The
 * original property schema travels as Zod metadata, which the SDK copies into
 * the schema it advertises, so the model still sees nested fields, enums and
 * descriptions.
 */
export function jsonSchemaToZodShape(schema: Record<string, unknown>): ZodRawShape {
  const properties = (schema.properties ?? {}) as Record<string, unknown>;
  const required = new Set(
    Array.isArray(schema.required) ? (schema.required as unknown[]).map(String) : [],
  );

  const inlineRefs = createRefInliner(schema);
  const shape: ZodRawShape = {};
  for (const [key, property] of Object.entries(properties)) {
    const resolved = inlineRefs(property);
    const leaf = leafSchema(resolved);
    const base =
      resolved && typeof resolved === 'object' && !Array.isArray(resolved)
        ? leaf.meta(withoutId(resolved as Record<string, unknown>))
        : leaf;
    shape[key] = required.has(key) ? base : base.optional();
  }
  return shape;
}

/**
 * Expose the runtime tool port (built-in gateway + harness channel tools)
 * to the Claude Code SDK as an in-process MCP server. Without this the
 * vendor runtime had no `anvio_channel__reply` and no
 * `anvio_channel__request_approval` at all — the whole harness tool surface
 * was unreachable from the default runtime (issue #69).
 */
export function createAnvioMcpServer(
  toolPort: RuntimeToolPort,
  ctx: RuntimeToolContext,
): McpServerConfig {
  return createSdkMcpServer({
    name: ANVIO_MCP_SERVER_NAME,
    tools: buildAnvioToolDefinitions(toolPort, ctx),
  });
}

/** Exposed separately so the bridging behaviour is testable without a server. */
export function buildAnvioToolDefinitions(toolPort: RuntimeToolPort, ctx: RuntimeToolContext) {
  const definitions: ModelToolDefinition[] = toolPort.getModelToolDefinitions?.() ?? [];

  return definitions.map((definition) =>
    tool(
      definition.name,
      definition.description,
      jsonSchemaToZodShape(definition.inputSchema),
      async (args) => {
        const result = await toolPort.call(
          { name: definition.name, arguments: (args ?? {}) as Record<string, unknown> },
          ctx,
        );
        const payload =
          result.status === 'failed'
            ? (result.error ?? `${definition.name} failed`)
            : JSON.stringify(result.output ?? null);
        return {
          content: [{ type: 'text' as const, text: payload }],
          isError: result.status === 'failed',
        };
      },
    ),
  );
}
