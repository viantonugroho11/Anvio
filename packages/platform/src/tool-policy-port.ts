import {
  decideToolCall,
  type BuiltinToolCall,
  type BuiltinToolResult,
  type ModelToolDefinition,
  type RuntimeToolContext,
  type RuntimeToolPort,
  type ToolPolicyResolver,
} from '@anvio/core';

/**
 * Channel output tools carry the agent's reply and approval requests. Denying
 * them would leave the user with silence, so the policy never applies to them.
 */
const ALWAYS_ALLOWED_PREFIX = 'anvio_channel__';

/**
 * Wraps the runtime tool port so every tool call — built-in, MCP or harness, on
 * the local loop and on vendor runtimes that call back into Anvio tools — goes
 * through one policy decision (T-006). Listing is per-process and has no agent
 * context, so enforcement is at call time; a denied call returns a failed result
 * the model can read and route around.
 */
export function createPolicyEnforcingToolPort(
  inner: RuntimeToolPort,
  resolver: ToolPolicyResolver,
): RuntimeToolPort {
  return {
    listTools: () => inner.listTools(),
    getToolInstructions: () => inner.getToolInstructions(),
    getModelToolDefinitions: inner.getModelToolDefinitions
      ? (): ModelToolDefinition[] => inner.getModelToolDefinitions!()
      : undefined,
    async call(call: BuiltinToolCall, ctx: RuntimeToolContext): Promise<BuiltinToolResult> {
      if (!call.name.startsWith(ALWAYS_ALLOWED_PREFIX)) {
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
        }
      }
      return inner.call(call, ctx);
    },
  };
}
