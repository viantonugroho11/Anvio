import type {
  BuiltinToolCall,
  BuiltinToolResult,
  ModelToolDefinition,
  RuntimeToolContext,
  RuntimeToolPort,
} from '@anvio/core';
import type { McpBridge } from './mcp-bridge.js';
import {
  formatMcpToolName,
  type McpFirstCallGate,
  parseMcpToolName,
} from './mcp-first-call-gate.js';
import {
  MCP_CALL_TOOL,
  MCP_DESCRIBE_TOOL,
  MCP_SEARCH_TOOL,
  MCP_SEARCH_TOOLS,
  shouldUseToolSearch,
  toolSearchDefinitions,
  type McpToolSearchMode,
} from './mcp-tool-search.js';

export interface McpToolPortOptions {
  mcpBridge: McpBridge;
  gate: McpFirstCallGate;
  /** Pre-loaded MCP tool full names (anvio_mcp__server__tool). */
  mcpToolNames?: string[];
  mcpToolDefinitions?: ModelToolDefinition[];
  /** Replace the MCP tools with three search tools (ADR-0042); off when omitted. */
  toolSearch?: { mode: McpToolSearchMode; thresholdTokens: number };
  /** Runs after a successful MCP call. These calls never reach the tool gateway's own hook. */
  onToolCompleted?: (
    ctx: RuntimeToolContext,
    call: BuiltinToolCall,
    result: BuiltinToolResult,
  ) => void | Promise<void>;
}

function mapMcpStatus(status: 'completed' | 'failed' | 'skipped'): BuiltinToolResult['status'] {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'skipped':
      return 'skipped';
    default: {
      const _exhaustive: never = status;
      void _exhaustive;
      return 'failed';
    }
  }
}

function pendingApprovalResult(
  call: BuiltinToolCall,
  serverId: string,
  toolName: string,
  scope: string | undefined,
): BuiltinToolResult {
  const requestId = crypto.randomUUID();
  const summary = `Approve first MCP use: ${serverId}.${toolName} (grants ${scope})`;
  return {
    name: call.name,
    output: { summary, serverId, toolName, arguments: call.arguments },
    status: 'pending_approval',
    approvalRequestId: requestId,
  };
}

/** Exposes MCP bridge tools to the agent runtime with optional first-call approval. */
export class McpToolPort implements RuntimeToolPort {
  private mcpToolNames: string[];
  private mcpToolDefinitions: ModelToolDefinition[];
  /** What the model is shown: the MCP tools themselves, or the search tools. */
  private visible: { names: string[]; definitions: ModelToolDefinition[]; search: boolean };

  constructor(
    private readonly inner: RuntimeToolPort,
    private readonly options: McpToolPortOptions,
  ) {
    this.mcpToolNames = options.mcpToolNames ?? [];
    this.mcpToolDefinitions = options.mcpToolDefinitions ?? [];
    this.visible = this.computeVisible();
  }

  /** Swap the MCP catalog in place after a server is added or removed (ADR-0036). */
  setCatalog(catalog: { names: string[]; definitions: ModelToolDefinition[] }): void {
    this.mcpToolNames = catalog.names;
    this.mcpToolDefinitions = catalog.definitions;
    this.visible = this.computeVisible();
  }

  /** Swap the tools of one server, keeping its place in the list. */
  setServerCatalog(
    serverId: string,
    catalog: { names: string[]; definitions: ModelToolDefinition[] },
  ): void {
    const isOwn = (name: string) => parseMcpToolName(name)?.serverId === serverId;
    this.setCatalog({
      names: replaceOwn(this.mcpToolNames, isOwn, catalog.names),
      definitions: replaceOwn(
        this.mcpToolDefinitions,
        (tool) => isOwn(tool.name),
        catalog.definitions,
      ),
    });
  }

  /** Every MCP tool, also while the model only sees the search tools. */
  getCatalog(): ModelToolDefinition[] {
    return this.mcpToolDefinitions;
  }

  private computeVisible(): typeof this.visible {
    const { mode, thresholdTokens } = this.options.toolSearch ?? {
      mode: 'off',
      thresholdTokens: 0,
    };
    if (!shouldUseToolSearch(mode, thresholdTokens, this.mcpToolDefinitions)) {
      return { names: this.mcpToolNames, definitions: this.mcpToolDefinitions, search: false };
    }
    return {
      names: MCP_SEARCH_TOOLS,
      definitions: toolSearchDefinitions(this.mcpToolDefinitions),
      search: true,
    };
  }

  listTools(): string[] {
    return [...this.inner.listTools(), ...this.visible.names];
  }

  getToolInstructions(): string {
    if (this.mcpToolNames.length === 0) return this.inner.getToolInstructions();
    if (this.visible.search) {
      return [
        this.inner.getToolInstructions(),
        [
          '## MCP tools',
          `Tools of the connected MCP servers are loaded on demand: find one with ${MCP_SEARCH_TOOL}, load its schema with ${MCP_DESCRIBE_TOOL}, run it with ${MCP_CALL_TOOL}.`,
          'First use of each MCP server per session may require human approval.',
        ].join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    const mcpLines = this.mcpToolDefinitions
      .map((tool) => `- ${tool.name}: ${tool.description}`)
      .join('\n');
    return [
      this.inner.getToolInstructions(),
      [
        '## MCP tools',
        'First use of each MCP server per session may require human approval.',
        'Tool names use the form anvio_mcp__{server}__{tool}.',
        '',
        mcpLines,
      ].join('\n'),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  getModelToolDefinitions(): ModelToolDefinition[] {
    const inner = this.inner.getModelToolDefinitions?.() ?? [];
    return [...inner, ...this.visible.definitions];
  }

  async call(call: BuiltinToolCall, ctx: RuntimeToolContext): Promise<BuiltinToolResult> {
    if (!call.name.startsWith('anvio_mcp__')) {
      return this.inner.call(call, ctx);
    }

    const parsed = parseMcpToolName(call.name);
    if (!parsed) {
      return {
        name: call.name,
        output: null,
        status: 'failed',
        error: 'Invalid MCP tool name',
      };
    }

    const { serverId, toolName } = parsed;
    if (await this.options.gate.needsApproval(ctx.sessionId, serverId, toolName)) {
      const scope = await this.options.gate.scopeOf(call.name);
      return pendingApprovalResult(call, serverId, toolName, scope);
    }

    const outcome = await this.options.mcpBridge.callTool({
      serverId,
      toolName,
      arguments: call.arguments,
    });

    const result: BuiltinToolResult = {
      name: call.name,
      output: outcome.output,
      status: mapMcpStatus(outcome.status),
      error: outcome.error,
    };
    if (result.status === 'completed' && this.options.onToolCompleted) {
      // The tool already ran, so a failing observer must not make the model retry it.
      try {
        await this.options.onToolCompleted(ctx, call, result);
      } catch (error) {
        console.error(`[mcp] onToolCompleted hook failed for ${call.name}:`, error);
      }
    }
    return result;
  }
}

function replaceOwn<T>(items: T[], isOwn: (item: T) => boolean, replacement: T[]): T[] {
  const first = items.findIndex(isOwn);
  const at = first < 0 ? items.length : first;
  const others = items.filter((item) => !isOwn(item));
  return [...others.slice(0, at), ...replacement, ...others.slice(at)];
}

export interface McpServerCatalogEntry {
  id: string;
  allowedTools?: string[];
  askTools?: string[];
}

/** Model APIs reject these at the schema root, failing the whole request. */
const ROOT_COMBINATORS = new Set(['oneOf', 'anyOf', 'allOf', 'not', 'enum']);

/**
 * The model must see the arguments the server declared: runtimes validate calls
 * against this schema and strip whatever it does not list. Dropped root
 * combinators are still enforced by the MCP server itself.
 */
function toModelInputSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!schema) return { type: 'object', properties: {}, additionalProperties: true };
  const kept = Object.fromEntries(
    Object.entries(schema).filter(([key]) => !ROOT_COMBINATORS.has(key)),
  );
  return { ...kept, type: 'object', properties: schema.properties ?? {} };
}

export async function loadMcpToolCatalog(
  mcpBridge: McpBridge,
  servers: McpServerCatalogEntry[],
): Promise<{ names: string[]; definitions: ModelToolDefinition[] }> {
  const names: string[] = [];
  const definitions: ModelToolDefinition[] = [];

  // Connecting is the slow part, so servers are listed at the same time.
  const listed = await Promise.all(servers.map(({ id }) => mcpBridge.listTools(id)));
  for (const [index, { id: serverId, allowedTools, askTools }] of servers.entries()) {
    const tools = listed[index]!;
    // A misspelt name protects nothing: on a trusted server the real tool would run unasked.
    const unknown = askTools?.filter((name) => !tools.some((tool) => tool.name === name)) ?? [];
    if (tools.length > 0 && unknown.length > 0 && !mcpBridge.getListError(serverId)) {
      console.warn(
        `[mcp] ${serverId}: askTools names tools this server does not offer: ${unknown.join(', ')}`,
      );
    }
    for (const tool of tools) {
      if (allowedTools && allowedTools.length > 0 && !allowedTools.includes(tool.name)) {
        continue;
      }
      const fullName = formatMcpToolName(serverId, tool.name);
      names.push(fullName);
      definitions.push({
        name: fullName,
        description: tool.description,
        inputSchema: toModelInputSchema(tool.inputSchema),
      });
    }
  }

  return { names, definitions };
}

export function createMcpToolPort(
  inner: RuntimeToolPort,
  options: McpToolPortOptions,
): McpToolPort {
  return new McpToolPort(inner, options);
}

export { formatMcpToolName, parseMcpToolName };
