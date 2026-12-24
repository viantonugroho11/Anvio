import type { IntegrationEntry, IntegrationRegistry } from './integration-registry.js';
import { createMcpHttpClient, McpHttpClient } from './mcp-http-client.js';
import { createMcpOAuthProvider, type McpOAuthStore } from './mcp-oauth.js';
import { createMcpStdioClient, McpStdioClient } from './mcp-stdio-client.js';

type McpClient = McpStdioClient | McpHttpClient;
type LiveTransport = 'stdio' | 'http';

export interface McpToolCall {
  serverId: string;
  toolName: string;
  arguments?: Record<string, unknown>;
}

export interface McpToolResult {
  serverId: string;
  toolName: string;
  output: unknown;
  status: 'completed' | 'failed' | 'skipped';
  error?: string;
  transport?: 'stub' | LiveTransport;
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  /** JSON Schema of the arguments, as the server advertised it. */
  inputSchema?: Record<string, unknown>;
}

export interface McpServerHealth {
  serverId: string;
  enabled: boolean;
  transport: 'stub' | LiveTransport;
  connected: boolean;
  restartCount: number;
  toolCount: number;
  message: string;
}

export class McpBridge {
  private readonly clients = new Map<string, McpClient>();
  private readonly listErrors = new Map<string, string>();

  constructor(
    private readonly registry: IntegrationRegistry,
    private readonly stubTools: Record<string, McpToolDescriptor[]> = DEFAULT_STUB_TOOLS,
    private readonly oauthStore?: McpOAuthStore,
  ) {}

  /** Called with a server id when that server's tool list may have changed. */
  onToolsChanged?: (serverId: string) => void;

  async listTools(serverId: string): Promise<McpToolDescriptor[]> {
    const entry = await this.registry.get(serverId);
    if (!entry || !entry.enabled) return [];

    const stdioTools = await this.tryListStdioTools(entry);
    if (stdioTools) return stdioTools;

    return this.stubTools[serverId] ?? [{ name: 'ping', description: 'Health check' }];
  }

  /** Why the last listing of this server failed; undefined when it succeeded. */
  getListError(serverId: string): string | undefined {
    return this.listErrors.get(serverId);
  }

  async callTool(call: McpToolCall): Promise<McpToolResult> {
    const entry = await this.registry.get(call.serverId);
    if (!entry) {
      return {
        serverId: call.serverId,
        toolName: call.toolName,
        output: null,
        status: 'failed',
        error: `MCP server not found: ${call.serverId}`,
      };
    }
    if (!entry.enabled) {
      return {
        serverId: call.serverId,
        toolName: call.toolName,
        output: null,
        status: 'skipped',
        error: 'Integration disabled',
      };
    }
    // allowedTools used to filter only the model-facing catalog; blueprint and
    // workflow steps call the bridge directly and could reach any tool (T-006).
    const allowedTools = entry.server.allowedTools;
    if (allowedTools && allowedTools.length > 0 && !allowedTools.includes(call.toolName)) {
      return {
        serverId: call.serverId,
        toolName: call.toolName,
        output: null,
        status: 'failed',
        error: `Tool ${call.toolName} is not in allowedTools for MCP server ${call.serverId}`,
      };
    }

    const stdioResult = await this.tryCallStdioTool(entry, call);
    if (stdioResult) return stdioResult;

    return {
      serverId: call.serverId,
      toolName: call.toolName,
      output: {
        ok: true,
        server: call.serverId,
        tool: call.toolName,
        args: call.arguments ?? {},
        message: `[MCP stub] ${call.serverId}.${call.toolName} executed`,
      },
      status: 'completed',
      transport: 'stub',
    };
  }

  async testServer(
    serverId: string,
  ): Promise<{ ok: boolean; tools: McpToolDescriptor[]; message: string }> {
    const entry = await this.registry.get(serverId);
    if (!entry) {
      return { ok: false, tools: [], message: `Server not configured: ${serverId}` };
    }
    if (!entry.enabled) {
      return { ok: false, tools: [], message: `Server disabled: ${serverId}` };
    }
    const tools = await this.listTools(serverId);
    const error = this.listErrors.get(serverId);
    if (error) return { ok: false, tools: [], message: `Server ${serverId} failed: ${error}` };
    const transport = liveTransport(entry) ?? 'stub';
    return {
      ok: true,
      tools,
      message: `Server ${serverId} ready (${tools.length} tools, ${transport})`,
    };
  }

  async close(): Promise<void> {
    await Promise.all([...this.clients.values()].map((client) => client.close()));
    this.clients.clear();
  }

  /** Health snapshot for configured MCP servers (stdio pool state + tool counts). */
  async getHealthReport(): Promise<McpServerHealth[]> {
    const entries = await this.registry.list();
    const report: McpServerHealth[] = [];

    for (const entry of entries) {
      if (!entry.enabled) {
        report.push({
          serverId: entry.id,
          enabled: false,
          transport: entry.server.transport ?? 'stdio',
          connected: false,
          restartCount: 0,
          toolCount: 0,
          message: 'disabled',
        });
        continue;
      }

      const transport = liveTransport(entry) ?? 'stub';
      const client = this.clients.get(entry.id);
      const tools = await this.listTools(entry.id);
      report.push({
        serverId: entry.id,
        enabled: true,
        transport,
        connected: client?.isConnected() ?? false,
        restartCount: client?.getRestartCount() ?? 0,
        toolCount: tools.length,
        message: this.listErrors.get(entry.id) ?? `${transport} (${tools.length} tools)`,
      });
    }

    return report;
  }

  private async tryListStdioTools(entry: IntegrationEntry): Promise<McpToolDescriptor[] | null> {
    const transport = liveTransport(entry);
    if (!transport) return null;
    try {
      const client = await this.getClient(entry);
      const tools = await client.listTools();
      this.listErrors.delete(entry.id);
      return tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.listErrors.set(entry.id, message);
      // No stand-in tools: they would advertise something that cannot be called.
      console.error(`[mcp-${transport}] ${entry.id}: ${message}`);
      return [];
    }
  }

  private async tryCallStdioTool(
    entry: IntegrationEntry,
    call: McpToolCall,
  ): Promise<McpToolResult | null> {
    const transport = liveTransport(entry);
    if (!transport) return null;
    try {
      const client = await this.getClient(entry);
      const output = await client.callTool(call.toolName, call.arguments ?? {});
      return {
        serverId: call.serverId,
        toolName: call.toolName,
        output,
        status: 'completed',
        transport,
      };
    } catch (error) {
      return {
        serverId: call.serverId,
        toolName: call.toolName,
        output: null,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
        transport,
      };
    }
  }

  /** Drop a cached stdio client so the next call respawns from current config. */
  invalidate(serverId: string): void {
    this.invalidateStdioClient(serverId);
  }

  private invalidateStdioClient(serverId: string): void {
    const client = this.clients.get(serverId);
    if (client) {
      client.invalidate();
      this.clients.delete(serverId);
    }
  }

  private async getClient(entry: IntegrationEntry): Promise<McpClient> {
    const existing = this.clients.get(entry.id);
    if (existing) return existing;

    const client: McpClient =
      entry.server.transport === 'http'
        ? createMcpHttpClient(entry.server, {
            authProvider:
              entry.server.auth === 'oauth'
                ? () => createMcpOAuthProvider(entry.id, entry.server, this.oauthStore)
                : undefined,
          })
        : createMcpStdioClient(entry.server);
    client.onToolsChanged = () => this.onToolsChanged?.(entry.id);
    this.clients.set(entry.id, client);
    await client.start();
    return client;
  }
}

function liveTransport(entry: IntegrationEntry): LiveTransport | null {
  if (process.env.ANVIO_MCP_STUB === '1') return null;
  if (entry.server.transport === 'stub') return null;
  return entry.server.transport === 'http' ? 'http' : 'stdio';
}

const DEFAULT_STUB_TOOLS: Record<string, McpToolDescriptor[]> = {
  github: [
    { name: 'create_issue', description: 'Create a GitHub issue' },
    { name: 'search_code', description: 'Search repository code' },
  ],
  atlassian: [{ name: 'create_jira_issue', description: 'Create Jira issue' }],
};

export function createMcpBridge(
  registry: IntegrationRegistry,
  options: { oauthStore?: McpOAuthStore } = {},
): McpBridge {
  return new McpBridge(registry, DEFAULT_STUB_TOOLS, options.oauthStore);
}

export { createMcpStdioClient, McpStdioClient, createMcpHttpClient, McpHttpClient };
