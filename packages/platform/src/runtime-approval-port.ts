import type { ChannelType, RuntimeApprovalPort } from '@anvio/core';
import {
  MCP_CALL_TOOL,
  MCP_DESCRIBE_TOOL,
  MCP_SEARCH_TOOL,
  type McpFirstCallGate,
} from '@anvio/integrations';

/** How the Claude Code SDK names tools served by Anvio's in-process MCP server. */
const SDK_PREFIX = 'mcp__anvio__';

export interface RuntimeApprovalPortDeps {
  requestApprovalAndWait: (
    sessionId: string,
    channel: ChannelType,
    summary: string,
    toolName: string,
    input: Record<string, unknown>,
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
 * Lets a vendor runtime hold its own tool call open on a channel approval (issue #69).
 *
 * An MCP tool passes two gates on such a runtime: the vendor's permission prompt
 * and Anvio's first-call gate. The second only returns "pending", which nothing
 * resumes inside a vendor turn, so the tool was refused after every approval.
 * One human decision therefore settles both, and a tool the first-call gate
 * already lets through is not asked about again.
 */
export function createRuntimeApprovalPort(deps: RuntimeApprovalPortDeps): RuntimeApprovalPort {
  const { mcpGate } = deps;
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

      const approved = await deps.requestApprovalAndWait(
        sessionId,
        request.channel as ChannelType,
        summary,
        toolName,
        input,
      );
      if (approved && mcpTool) await mcpGate.approveToolName(sessionId, mcpTool);
      return { approved, reason: approved ? undefined : 'Approval denied or timed out' };
    },
  };
}
