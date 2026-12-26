import type { McpServerSpec } from '@anvio/core';

const MCP_TOOL_PREFIX = 'anvio_mcp__';

export function formatMcpToolName(serverId: string, toolName: string): string {
  return `${MCP_TOOL_PREFIX}${serverId}__${toolName}`;
}

export function parseMcpToolName(fullName: string): { serverId: string; toolName: string } | null {
  if (!fullName.startsWith(MCP_TOOL_PREFIX)) return null;
  const rest = fullName.slice(MCP_TOOL_PREFIX.length);
  const splitIndex = rest.indexOf('__');
  if (splitIndex <= 0) return null;
  return {
    serverId: rest.slice(0, splitIndex),
    toolName: rest.slice(splitIndex + 2),
  };
}

export function mcpApprovalKey(serverId: string, toolName: string): string {
  return `${serverId}/${toolName}`;
}

/** The approval part of a server's entry in servers.yaml. */
export type McpServerTrustPolicy = Pick<McpServerSpec, 'trust' | 'askTools'>;

export interface McpFirstCallGateOptions {
  /** Whether servers without their own `trust` ask on first use. */
  enabled?: boolean;
  getServerPolicy?: (
    serverId: string,
  ) => Promise<McpServerTrustPolicy | undefined> | McpServerTrustPolicy | undefined;
  getApproved?: (sessionId: string) => Promise<string[]> | string[];
  persistApproved?: (sessionId: string, keys: string[]) => Promise<void> | void;
}

/** Tracks what a person approved per session: MCP servers, and tools of a vendor runtime. */
export class McpFirstCallGate {
  private readonly memory = new Map<string, Set<string>>();
  private readonly enabled: boolean;
  private readonly getServerPolicy?: McpFirstCallGateOptions['getServerPolicy'];
  private readonly getApproved?: McpFirstCallGateOptions['getApproved'];
  private readonly persistApproved?: McpFirstCallGateOptions['persistApproved'];

  constructor(options: McpFirstCallGateOptions = {}) {
    this.enabled = options.enabled ?? true;
    this.getServerPolicy = options.getServerPolicy;
    this.getApproved = options.getApproved;
    this.persistApproved = options.persistApproved;
  }

  async isApproved(sessionId: string, serverId: string, toolName: string): Promise<boolean> {
    return this.isGranted(sessionId, await this.keyFor(serverId, toolName));
  }

  /** One approval covers the whole server; a tool in `askTools` is only covered by its own. */
  async approve(sessionId: string, serverId: string, toolName: string): Promise<void> {
    await this.grant(sessionId, await this.keyFor(serverId, toolName));
  }

  private async keyFor(serverId: string, toolName: string): Promise<string> {
    const policy = await this.getServerPolicy?.(serverId);
    return mcpApprovalKey(serverId, policy?.askTools?.includes(toolName) ? toolName : '*');
  }

  /** What approving a full `anvio_mcp__server__tool` name covers; undefined when malformed. */
  async scopeOf(fullToolName: string): Promise<string | undefined> {
    const parsed = parseMcpToolName(fullToolName);
    return parsed ? this.keyFor(parsed.serverId, parsed.toolName) : undefined;
  }

  /** Whether a person already allowed `key` in this session. */
  async isGranted(sessionId: string, key: string): Promise<boolean> {
    if (this.memory.get(sessionId)?.has(key)) return true;
    const persisted = await this.getApproved?.(sessionId);
    return Array.isArray(persisted) && persisted.includes(key);
  }

  async grant(sessionId: string, key: string): Promise<void> {
    const set = this.memory.get(sessionId) ?? new Set<string>();
    set.add(key);
    this.memory.set(sessionId, set);

    const persisted = new Set(await this.getApproved?.(sessionId));
    persisted.add(key);
    await this.persistApproved?.(sessionId, [...persisted]);
  }

  async approveToolName(sessionId: string, fullToolName: string): Promise<boolean> {
    const parsed = parseMcpToolName(fullToolName);
    if (!parsed) return false;
    await this.approve(sessionId, parsed.serverId, parsed.toolName);
    return true;
  }

  /** True when a human must still approve this tool before it runs in this session. */
  async needsApproval(sessionId: string, serverId: string, toolName: string): Promise<boolean> {
    const policy = await this.getServerPolicy?.(serverId);
    const asks =
      policy?.askTools?.includes(toolName) ||
      (policy?.trust ? policy.trust === 'ask' : this.enabled);
    return asks && !(await this.isApproved(sessionId, serverId, toolName));
  }

  /** `needsApproval` for a full `anvio_mcp__server__tool` name; malformed names are not allowed. */
  async isToolNameAllowed(sessionId: string, fullToolName: string): Promise<boolean> {
    const parsed = parseMcpToolName(fullToolName);
    if (!parsed) return false;
    return !(await this.needsApproval(sessionId, parsed.serverId, parsed.toolName));
  }

  resetSession(sessionId: string): void {
    this.memory.delete(sessionId);
  }
}

export function createMcpFirstCallGate(options?: McpFirstCallGateOptions): McpFirstCallGate {
  return new McpFirstCallGate(options);
}
