import type {
  BuiltinToolCall,
  BuiltinToolResult,
  ModelToolDefinition,
  RuntimeToolContext,
  RuntimeToolPort,
} from '@anvio/core';
import { parseMcpToolName } from './mcp-first-call-gate.js';
import type { McpToolPort } from './mcp-tool-port.js';

export const MCP_SEARCH_TOOL = 'anvio_mcp_search';
export const MCP_DESCRIBE_TOOL = 'anvio_mcp_describe';
export const MCP_CALL_TOOL = 'anvio_mcp_call';
export const MCP_SEARCH_TOOLS = [MCP_SEARCH_TOOL, MCP_DESCRIBE_TOOL, MCP_CALL_TOOL];

export type McpToolSearchMode = 'auto' | 'on' | 'off';

const CHARS_PER_TOKEN = 4;
/** About 2,000 tokens of tool names in the search tool's description. */
const LISTING_MAX_CHARS = 8_000;
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 25;
const MAX_DESCRIBE = 10;
const MAX_DESCRIPTION_CHARS = 300;

export function shouldUseToolSearch(
  mode: McpToolSearchMode,
  thresholdTokens: number,
  definitions: ModelToolDefinition[],
): boolean {
  if (mode === 'off' || definitions.length === 0) return false;
  if (mode === 'on') return true;
  return JSON.stringify(definitions).length / CHARS_PER_TOKEN > thresholdTokens;
}

/** The three tools the model sees instead of the MCP catalog. */
export function toolSearchDefinitions(catalog: ModelToolDefinition[]): ModelToolDefinition[] {
  return [
    {
      name: MCP_SEARCH_TOOL,
      description: [
        `Search ${catalog.length} tools of connected MCP servers, which are loaded on demand.`,
        `Returns names and descriptions; ${MCP_DESCRIBE_TOOL} loads argument schemas and ${MCP_CALL_TOOL} runs a tool.`,
        'Search here before saying that something in these areas cannot be done.',
        '',
        listCatalog(catalog),
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keywords: server, action and object.' },
          limit: {
            type: 'integer',
            description: `Most results to return (default ${DEFAULT_LIMIT}).`,
          },
        },
        required: ['query'],
      },
    },
    {
      name: MCP_DESCRIBE_TOOL,
      description: `Load the full argument schemas of MCP tools found with ${MCP_SEARCH_TOOL}.`,
      inputSchema: {
        type: 'object',
        properties: {
          names: {
            type: 'array',
            items: { type: 'string' },
            description: `Exact tool names, at most ${MAX_DESCRIBE}.`,
          },
        },
        required: ['names'],
      },
    },
    {
      name: MCP_CALL_TOOL,
      description: `Run one MCP tool. Load its schema with ${MCP_DESCRIBE_TOOL} first unless you already know it. Approvals apply as for any tool.`,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Exact tool name.' },
          arguments: { type: 'object', description: "Arguments matching the tool's schema." },
        },
        required: ['name', 'arguments'],
      },
    },
  ];
}

/** Every server is named; its tools are listed while they fit. */
function listCatalog(catalog: ModelToolDefinition[]): string {
  const servers = new Map<string, string[]>();
  for (const { name } of catalog) {
    const serverId = parseMcpToolName(name)?.serverId ?? 'other';
    servers.set(serverId, [...(servers.get(serverId) ?? []), name]);
  }
  let left = LISTING_MAX_CHARS;
  return [...servers]
    .map(([serverId, names]) => {
      const head = `- ${serverId} (${names.length} tools)`;
      const full = `${head}: ${names.join(', ')}`;
      if (full.length > left) return `${head}: names not listed, use search`;
      left -= full.length;
      return full;
    })
    .join('\n');
}

function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Tools ranked by how many query words they match, a match in the name counting most. */
export function searchCatalog(
  catalog: ModelToolDefinition[],
  query: string,
  limit: number,
): ModelToolDefinition[] {
  const terms = [...new Set(words(query))];
  const score = (tool: ModelToolDefinition): number => {
    const name = words(tool.name.replace(/^anvio_mcp__/, ''));
    const description = words(tool.description);
    const parameters = words(Object.keys(tool.inputSchema.properties ?? {}).join(' '));
    return terms.reduce((sum, term) => {
      if (name.includes(term)) return sum + 4;
      if (
        term.length > 2 &&
        name.some((word) => word.startsWith(term) || (term.startsWith(word) && word.length > 2))
      )
        return sum + 3;
      if (description.includes(term)) return sum + 2;
      return parameters.includes(term) ? sum + 1 : sum;
    }, 0);
  };
  return catalog
    .map((tool) => ({ tool, score: score(tool) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.tool);
}

function clip(text: string): string {
  return text.length > MAX_DESCRIPTION_CHARS ? `${text.slice(0, MAX_DESCRIPTION_CHARS)}…` : text;
}

function parseArguments(raw: unknown): Record<string, unknown> | undefined {
  let value = raw ?? {};
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Turns `anvio_mcp_call` into a call of the tool it names. This has to be the
 * outermost port: the agent's tool policy, `approvals.requiredFor`, trust and
 * first-call approval all decide by tool name and must see the real one.
 */
export function createMcpToolSearchPort(
  inner: RuntimeToolPort,
  mcpToolPort: McpToolPort,
): RuntimeToolPort {
  const failed = (name: string, error: string): BuiltinToolResult => ({
    name,
    output: null,
    status: 'failed',
    error,
  });

  return {
    listTools: () => inner.listTools(),
    getToolInstructions: () => inner.getToolInstructions(),
    getModelToolDefinitions: () => inner.getModelToolDefinitions?.() ?? [],
    async call(call: BuiltinToolCall, ctx: RuntimeToolContext): Promise<BuiltinToolResult> {
      if (!MCP_SEARCH_TOOLS.includes(call.name)) return inner.call(call, ctx);
      const catalog = mcpToolPort.getCatalog();
      const find = (name: unknown) => catalog.find((tool) => tool.name === name);

      if (call.name === MCP_SEARCH_TOOL) {
        const query = String(call.arguments.query ?? '');
        const limit = Math.min(
          Math.max(Number(call.arguments.limit) || DEFAULT_LIMIT, 1),
          MAX_LIMIT,
        );
        const tools = searchCatalog(catalog, query, limit).map((tool) => ({
          name: tool.name,
          description: clip(tool.description),
          required: tool.inputSchema.required ?? [],
        }));
        return {
          name: call.name,
          status: 'completed',
          output: tools.length > 0 ? { tools } : { tools, hint: 'No match. Try other keywords.' },
        };
      }

      if (call.name === MCP_DESCRIBE_TOOL) {
        const raw = call.arguments.names;
        const names = (Array.isArray(raw) ? raw : [raw]).slice(0, MAX_DESCRIBE);
        const tools = names.flatMap((name) => find(name) ?? []);
        const unknown = names.filter((name) => !find(name));
        return {
          name: call.name,
          status: 'completed',
          output: { tools, ...(unknown.length > 0 ? { unknown } : {}) },
        };
      }

      const tool = find(call.arguments.name);
      if (!tool) {
        return failed(
          call.name,
          `Unknown MCP tool: ${String(call.arguments.name)}. Use ${MCP_SEARCH_TOOL} to find the exact name.`,
        );
      }
      const args = parseArguments(call.arguments.arguments);
      if (!args) return failed(call.name, '"arguments" must be a JSON object');
      const required = Array.isArray(tool.inputSchema.required) ? tool.inputSchema.required : [];
      const missing = required.filter((key) => !(String(key) in args));
      if (missing.length > 0) {
        return failed(
          call.name,
          `Missing arguments for ${tool.name}: ${missing.join(', ')}. Schema: ${JSON.stringify(tool.inputSchema)}`,
        );
      }
      return inner.call({ ...call, name: tool.name, arguments: args }, ctx);
    },
  };
}
