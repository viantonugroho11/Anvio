import type { ChannelType, RuntimeApprovalPort } from '@anvio/core';
import type { McpFirstCallGate } from '@anvio/integrations';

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
      const { sessionId, toolName } = request;
      const mcpTool = toolName.startsWith(`${SDK_PREFIX}anvio_mcp__`)
        ? toolName.slice(SDK_PREFIX.length)
        : undefined;
      if (mcpTool && (await mcpGate.isToolNameAllowed(sessionId, mcpTool))) {
        return { approved: true };
      }

      const approved = await deps.requestApprovalAndWait(
        sessionId,
        request.channel as ChannelType,
        request.summary,
        toolName,
        request.input,
      );
      if (approved && mcpTool) await mcpGate.approveToolName(sessionId, mcpTool);
      return { approved, reason: approved ? undefined : 'Approval denied or timed out' };
    },
  };
}
