import {
  describeToolActivity,
  isReadOnlyTool,
  type BuiltinToolResult,
  type ChatMessage,
  type ModelToolCall,
  type RuntimeToolContext,
  type RuntimeToolPort,
} from '@anvio/core';
import { formatToolResultMessage } from '@anvio/tools';

const DEFAULT_MAX_TOOL_OUTPUT_CHARS = 8_000;

export const DEFAULT_MAX_TOOL_ITERATIONS = 5;

export function resolveMaxToolOutputChars(): number {
  const raw = process.env.ANVIO_MAX_TOOL_OUTPUT_CHARS;
  if (raw === undefined) return DEFAULT_MAX_TOOL_OUTPUT_CHARS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MAX_TOOL_OUTPUT_CHARS;
}

const DEFAULT_MAX_PARALLEL_TOOLS = 4;

/**
 * Upper bound on read-only tool calls run at once (T-029). `1` restores fully
 * sequential rounds.
 */
export function resolveMaxParallelTools(): number {
  const parsed = Number.parseInt(process.env.ANVIO_MAX_PARALLEL_TOOLS ?? '', 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_MAX_PARALLEL_TOOLS;
}

/**
 * Split calls into ordered batches: a run of consecutive read-only calls (up to
 * `maxParallel`) forms one batch; every other call is a batch of its own. Order
 * between batches is preserved, so a write still sees every read before it.
 */
export function batchToolCalls(calls: ModelToolCall[], maxParallel: number): ModelToolCall[][] {
  const batches: ModelToolCall[][] = [];
  let current: ModelToolCall[] = [];
  const flush = () => {
    if (current.length) batches.push(current);
    current = [];
  };
  for (const call of calls) {
    if (!isReadOnlyTool(call.name)) {
      flush();
      batches.push([call]);
      continue;
    }
    current.push(call);
    if (current.length >= maxParallel) flush();
  }
  flush();
  return batches;
}

export interface PendingToolApproval {
  requestId: string;
  toolName: string;
  summary: string;
}

/**
 * `native`: the provider returned structured `tool_use` calls; results go back as
 * `role: 'tool'` messages keyed by call id. `parsed`: calls were parsed from fenced
 * `anvio_tool` blocks in the text; results go back as `role: 'user'` messages.
 */
export type ToolCallFormat = 'native' | 'parsed';

export interface ToolRoundInput {
  toolPort: RuntimeToolPort;
  ctx: RuntimeToolContext;
  calls: ModelToolCall[];
  format: ToolCallFormat;
  signal?: AbortSignal;
}

export interface ToolRoundResult {
  /** One message per call, in call order — including calls that did not run. */
  toolMessages: ChatMessage[];
  pendingApproval?: PendingToolApproval;
}

export type ToolRoundEvent = { type: 'progress'; phase: string; activity?: string };

/**
 * Run one round of tool calls: side-effecting calls one at a time in order,
 * consecutive read-only built-ins concurrently (T-029).
 *
 * When a call needs human approval the round stops there, but every call still
 * gets a result message: the ones that ran keep their real results, the one
 * awaiting approval and any after it say they did not run. The two loops this
 * replaces returned only partial results and the runtime then dropped even those
 * from the approval checkpoint, so after resume the model re-ran side effects it
 * had already caused (audit CQ-004).
 */
export async function* executeToolRound(
  input: ToolRoundInput,
): AsyncGenerator<ToolRoundEvent, ToolRoundResult> {
  const { toolPort, ctx, calls, format, signal } = input;
  const maxOutputChars = resolveMaxToolOutputChars();
  const toolMessages: ChatMessage[] = [];
  const message = (call: ModelToolCall, content: string): ChatMessage =>
    format === 'native'
      ? { role: 'tool', name: call.name, toolCallId: call.id, content }
      : { role: 'user', content };

  const batches = batchToolCalls(calls, resolveMaxParallelTools());
  let index = 0;
  for (const batch of batches) {
    signal?.throwIfAborted();
    yield {
      type: 'progress',
      phase: `Running ${batch.map((c) => c.name).join(', ')}`,
      activity: describeToolActivity(batch[0]!.name, batch[0]!.arguments),
    };
    // Read-only batches run concurrently; results are still consumed in call
    // order so messages, approval handling and skips match the sequential loop.
    const results = await Promise.all(
      batch.map((call) =>
        abortable(
          toolPort.call({ name: call.name, arguments: call.arguments }, { ...ctx, signal }),
          signal,
        ),
      ),
    );

    for (let offset = 0; offset < batch.length; offset++, index++) {
      const call = batch[offset]!;
      const result = results[offset]!;

      if (result.status === 'pending_approval') {
        const pendingApproval: PendingToolApproval = {
          requestId: result.approvalRequestId || call.id,
          // The port may have resolved the call to another tool (`anvio_mcp_call`).
          toolName: result.name,
          summary: approvalSummary(call, result),
        };
        toolMessages.push(
          message(
            call,
            formatToolResultMessage(
              call.name,
              null,
              `Not executed yet: awaiting human approval (${pendingApproval.summary}).`,
            ),
          ),
        );
        for (const skipped of calls.slice(index + 1)) {
          toolMessages.push(
            message(
              skipped,
              formatToolResultMessage(
                skipped.name,
                null,
                `Not executed: ${call.name} in the same batch is awaiting human approval.`,
              ),
            ),
          );
        }
        return { toolMessages, pendingApproval };
      }

      toolMessages.push(
        message(
          call,
          formatToolResultMessage(call.name, result.output, result.error, { maxOutputChars }),
        ),
      );
    }
  }

  return { toolMessages };
}

function approvalSummary(call: ModelToolCall, result: BuiltinToolResult): string {
  // What the gate says comes first: `arguments` are written by the model, which
  // must not be able to describe its own call to the approver.
  if (result.output && typeof result.output === 'object' && 'summary' in result.output) {
    return String((result.output as { summary: unknown }).summary);
  }
  if (call.arguments.summary != null) return String(call.arguments.summary);
  return call.name;
}

/**
 * Settle with the abort reason as soon as `signal` fires. The underlying promise is
 * left to finish on its own — a tool that ignores `ctx.signal` keeps running — but
 * the run no longer waits for it.
 */
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
