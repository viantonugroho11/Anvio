import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describeToolActivity, type AgentStreamEvent } from '@anvio/core';

/** Turns the SDK's messages into `activity` events: what runs now, or nothing. */
export class ActivityTracker {
  private readonly running = new Map<string, string>();
  private last: string | undefined;

  see(message: SDKMessage): Extract<AgentStreamEvent, { type: 'activity' }> | undefined {
    if (message.type !== 'assistant' && message.type !== 'user') return undefined;
    const { content } = message.message;
    if (!Array.isArray(content)) return undefined;

    for (const block of content) {
      if (block.type === 'tool_use') {
        const activity = describeToolActivity(block.name, block.input as Record<string, unknown>);
        if (activity) this.running.set(block.id, activity);
      } else if (block.type === 'tool_result') {
        this.running.delete(block.tool_use_id);
      }
    }
    const activity = [...this.running.values()].at(-1);
    if (activity === this.last) return undefined;
    this.last = activity;
    return { type: 'activity', activity };
  }
}
