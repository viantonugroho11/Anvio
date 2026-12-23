import {
  decideToolCall,
  SEND_FILE_TOOL,
  type BuiltinToolCall,
  type BuiltinToolResult,
  type ModelToolDefinition,
  type RuntimeToolContext,
  type RuntimeToolPort,
  type ToolPolicyResolver,
} from '@anvio/core';
import { ToolApprovalGate } from './tool-approval-gate.js';

/**
 * Channel output tools carry the agent's reply and approval requests. Denying
 * them would leave the user with silence, so the policy never applies to them.
 * `send_file` is the exception: it moves workspace files off the machine, and an
 * agent that is refused can still reply.
 */
const ALWAYS_ALLOWED_PREFIX = 'anvio_channel__';

/**
 * Wraps the runtime tool port so every tool call — built-in, MCP or harness, on
 * the local loop and on vendor runtimes that call back into Anvio tools — goes
 * through one policy decision (T-006). Listing is per-process and has no agent
 * context, so enforcement is at call time; a denied call returns a failed result
 * the model can read and route around. A call the policy wants a human to see pauses
 * the run; after approval the agent repeats the call, which then runs once.
 */
export function createPolicyEnforcingToolPort(
  inner: RuntimeToolPort,
  resolver: ToolPolicyResolver,
  approvals: ToolApprovalGate = new ToolApprovalGate(),
): RuntimeToolPort {
  return {
    listTools: () => inner.listTools(),
    getToolInstructions: () => inner.getToolInstructions(),
    getModelToolDefinitions: inner.getModelToolDefinitions
      ? (): ModelToolDefinition[] => inner.getModelToolDefinitions!()
      : undefined,
    async call(call: BuiltinToolCall, ctx: RuntimeToolContext): Promise<BuiltinToolResult> {
      if (!call.name.startsWith(ALWAYS_ALLOWED_PREFIX) || call.name === SEND_FILE_TOOL) {
        const policy = await resolver.resolve(ctx.agentId);
        if (policy) {
          const decision = decideToolCall(policy, call.name);
          if (!decision.allowed) {
            return {
              name: call.name,
              output: null,
              status: 'failed',
              error:
                decision.reason === 'blocked'
                  ? `Tool ${call.name} is blocked by the tool policy for agent ${ctx.agentId}`
                  : `Tool ${call.name} is not in the tools allow-list of agent ${ctx.agentId}`,
            };
          }
          if (decision.requiresApproval && !approvals.consume(ctx.sessionId, call)) {
            return approvals.request(ctx.sessionId, call);
          }
        }
      }
      return inner.call(call, ctx);
    },
  };
}
