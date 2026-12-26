import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { VendorToolCompletedHandler } from '@anvio/core';

/** Anvio serves these itself and reports them through its own gateway. */
const ANVIO_TOOL_PREFIX = 'mcp__anvio__';

/** Only loads other tools, so it is not work of its own. */
const TOOL_SEARCH = 'ToolSearch';

/** Short one-liner for the approval prompt; the full input goes with it. */
export function summarizeToolCall(toolName: string, input: Record<string, unknown>): string {
  const command = input.command ?? input.file_path ?? input.path ?? input.url;
  return typeof command === 'string' && command.trim()
    ? `Run ${toolName}: ${command.trim().slice(0, 300)}`
    : `Run ${toolName}`;
}

interface ToolBlock {
  type?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
}

/**
 * Reports the tools that Claude Code ran by itself. They never pass through Anvio's
 * tool gateway, so the SDK's messages are the only place where they show up.
 */
export class VendorToolWatcher {
  private readonly running = new Map<
    string,
    { name: string; arguments: Record<string, unknown> }
  >();

  constructor(
    private readonly report: VendorToolCompletedHandler,
    private readonly ctx: Parameters<VendorToolCompletedHandler>[0],
  ) {}

  async see(message: SDKMessage): Promise<void> {
    if (message.type !== 'assistant' && message.type !== 'user') return;
    // A sub-agent's own steps; its result counts as the one call that started it.
    if (message.parent_tool_use_id) return;
    const { content } = message.message;
    if (!Array.isArray(content)) return;

    for (const block of content as ToolBlock[]) {
      if (message.type === 'assistant' && block.type === 'tool_use') this.started(block);
      if (message.type === 'user' && block.type === 'tool_result') await this.finished(block);
    }
  }

  private started({ id, name, input }: ToolBlock): void {
    if (!id || !name || name === TOOL_SEARCH || name.startsWith(ANVIO_TOOL_PREFIX)) return;
    this.running.set(id, { name, arguments: (input ?? {}) as Record<string, unknown> });
  }

  private async finished(block: ToolBlock): Promise<void> {
    const call = this.running.get(block.tool_use_id ?? '');
    if (!call) return;
    this.running.delete(block.tool_use_id!);
    // Failed and refused calls do not count, as in Anvio's own gateway.
    if (block.is_error) return;
    try {
      // The output alone, such as "done", does not say what was done.
      const output = `${summarizeToolCall(call.name, call.arguments)}\n${textOf(block.content)}`;
      await this.report(this.ctx, call, { name: call.name, status: 'completed', output });
    } catch (error) {
      // The tool already ran, so a failing observer must not end the turn.
      console.error(`[runtime:claude-code] onToolCompleted hook failed for ${call.name}:`, error);
    }
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part: { type?: string; text?: string }) => (part.type === 'text' ? part.text : ''))
    .filter(Boolean)
    .join('\n');
}
