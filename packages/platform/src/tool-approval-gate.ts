import { randomUUID } from 'node:crypto';
import type { BuiltinToolCall, BuiltinToolResult } from '@anvio/core';

/** Longest argument preview shown to the approver. */
const MAX_SUMMARY_ARGS = 600;

interface PendingCall {
  sessionId: string;
  key: string;
}

/**
 * Human approval for single tool calls (`approvals.requiredFor`, T-006).
 *
 * An approval covers exactly the call that was shown: same session, tool and
 * arguments, once. Approving `file_delete a.txt` therefore cannot be spent on
 * another path. Grants live in memory; after a restart the agent asks again
 * rather than running on an approval this process never saw.
 */
export class ToolApprovalGate {
  private readonly pending = new Map<string, PendingCall>();
  /** Approved, not yet used calls per session. */
  private readonly grants = new Map<string, Set<string>>();

  /** Uses up a matching approval; false when the call still needs one. */
  consume(sessionId: string, call: BuiltinToolCall): boolean {
    return this.grants.get(sessionId)?.delete(callKey(call)) ?? false;
  }

  /** The result that pauses the run until a human decides. */
  request(sessionId: string, call: BuiltinToolCall): BuiltinToolResult {
    // The model moved on to a different call, so an unused approval is stale.
    this.grants.delete(sessionId);
    const requestId = randomUUID();
    this.pending.set(requestId, { sessionId, key: callKey(call) });
    return {
      name: call.name,
      output: { summary: summarize(call), arguments: call.arguments },
      status: 'pending_approval',
      approvalRequestId: requestId,
    };
  }

  /** Record a decision. Unknown ids (MCP, harness, before a restart) are ignored. */
  decide(requestId: string, approved: boolean): void {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    this.pending.delete(requestId);
    if (approved) this.grants.set(pending.sessionId, new Set([pending.key]));
  }
}

function callKey(call: BuiltinToolCall): string {
  return `${call.name}\n${stableJson(call.arguments)}`;
}

/** JSON with sorted keys: a model may repeat the same call in another key order. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

function summarize(call: BuiltinToolCall): string {
  const args = stableJson(call.arguments);
  const shown =
    args.length > MAX_SUMMARY_ARGS
      ? `${args.slice(0, MAX_SUMMARY_ARGS)}… (${args.length - MAX_SUMMARY_ARGS} more characters)`
      : args;
  return `Run ${call.name.replace(/^anvio_tools__/, '')} ${shown}`;
}
