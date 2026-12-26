import type { ChannelType, RuntimeApprovalPort } from '@anvio/core';
import {
  MCP_CALL_TOOL,
  MCP_DESCRIBE_TOOL,
  MCP_SEARCH_TOOL,
  type McpFirstCallGate,
} from '@anvio/integrations';

/** How the Claude Code SDK names tools served by Anvio's in-process MCP server. */
const SDK_PREFIX = 'mcp__anvio__';

const DENIED = 'Approval denied or timed out';

export interface RuntimeApprovalPortDeps {
  requestApprovalAndWait: (
    sessionId: string,
    channel: ChannelType,
    summary: string,
    toolName: string,
    input: Record<string, unknown>,
    /** Shown to the approver, but not used to decide who may approve. */
    note?: string,
  ) => Promise<boolean>;
  mcpGate: McpFirstCallGate;
}

interface AskedCall {
  toolName: string;
  input: Record<string, unknown>;
  summary: string;
}

/** The human decides about the MCP tool that `anvio_mcp_call` names, not about the wrapper. */
function resolveSearchCall(request: AskedCall): AskedCall {
  const { name, arguments: args } = request.input;
  if (request.toolName !== SDK_PREFIX + MCP_CALL_TOOL) return request;
  if (typeof name !== 'string' || !name.startsWith('anvio_mcp__')) return request;
  return {
    toolName: SDK_PREFIX + name,
    input:
      args && typeof args === 'object' ? (args as Record<string, unknown>) : { arguments: args },
    summary: `Run ${name}`,
  };
}

/**
 * What one approval of a tool outside Anvio's MCP catalog covers: the MCP server
 * it belongs to, or the tool itself, such as `Bash`. A call that could not be traced
 * to a real tool is never remembered.
 */
function vendorToolGroup(toolName: string): string | undefined {
  if (toolName === SDK_PREFIX + MCP_CALL_TOOL) return undefined;
  if (toolName.startsWith(SDK_PREFIX)) return toolName;
  return /^mcp__.+?(?=__)/.exec(toolName)?.[0] ?? toolName;
}

function describeGroup(group: string): string {
  return group.endsWith('/*') ? `every ${group.slice(0, -2)} tool` : `every ${group} call`;
}

/**
 * Lets a vendor runtime hold its own tool call open on a channel approval (issue #69).
 *
 * An MCP tool passes two gates on such a runtime: the vendor's permission prompt
 * and Anvio's first-call gate. The second only returns "pending", which nothing
 * resumes inside a vendor turn, so the tool was refused after every approval.
 * One human decision therefore settles both, and a tool the first-call gate
 * already lets through is not asked about again. The vendor's own tools are
 * remembered for the session in the same way.
 */
export function createRuntimeApprovalPort(deps: RuntimeApprovalPortDeps): RuntimeApprovalPort {
  const { mcpGate } = deps;
  /** Calls made side by side share one question. */
  const asking = new Map<string, Promise<boolean>>();
  return {
    async requestApproval(request) {
      const { sessionId } = request;
      // Searching the catalog runs nothing.
      if ([MCP_SEARCH_TOOL, MCP_DESCRIBE_TOOL].some((t) => request.toolName === SDK_PREFIX + t)) {
        return { approved: true };
      }
      const { toolName, input, summary } = resolveSearchCall(request);
      const mcpTool = toolName.startsWith(`${SDK_PREFIX}anvio_mcp__`)
        ? toolName.slice(SDK_PREFIX.length)
        : undefined;
      if (mcpTool && (await mcpGate.isToolNameAllowed(sessionId, mcpTool))) {
        return { approved: true };
      }

      const group = mcpTool ? await mcpGate.scopeOf(mcpTool) : vendorToolGroup(toolName);
      const key = group && (mcpTool ? group : `tool:${group}`);
      if (key && (await mcpGate.isGranted(sessionId, key))) return { approved: true };

      const ask = async (): Promise<boolean> => {
        const granted = await deps.requestApprovalAndWait(
          sessionId,
          request.channel as ChannelType,
          summary,
          toolName,
          input,
          group && `Approving allows ${describeGroup(group)} until a new session starts.`,
        );
        if (granted && key) await mcpGate.grant(sessionId, key);
        return granted;
      };
      if (!key) {
        const approved = await ask();
        return { approved, reason: approved ? undefined : DENIED };
      }
      const slot = `${sessionId} ${key}`;
      const pending = asking.get(slot) ?? ask().finally(() => asking.delete(slot));
      asking.set(slot, pending);
      const approved = await pending;
      return { approved, reason: approved ? undefined : DENIED };
    },
  };
}
