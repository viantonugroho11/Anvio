import type { ChatMessage } from './types/common.js';
import type { CompactionConfig } from './schemas/workspace.schema.js';

/** Windows below this compact later: at 50% they would be summarized too often. */
const SMALL_WINDOW_TOKENS = 512_000;
const SMALL_WINDOW_THRESHOLD = 0.75;

/** Preparing the next summary starts this close to the trigger. */
const PREPARE_RATIO = 0.88;

/** Opens the message that stands in for the summarized part of a chat. */
export const COMPACTION_SUMMARY_PREFIX = '[Context compaction]';

export function isCompactionSummary(message: ChatMessage | undefined): boolean {
  return message?.role === 'user' && message.content.startsWith(COMPACTION_SUMMARY_PREFIX);
}

/** The message that replaces `count` summarized messages at the start of a history. */
export function compactionSummaryMessage(count: number, summary: string): ChatMessage {
  return {
    role: 'user',
    content:
      `${COMPACTION_SUMMARY_PREFIX} ${count} earlier messages were replaced by this summary. ` +
      `It is background, not a new request: answer the messages after it.\n\n${summary}`,
  };
}

/** How many original messages the summary at the start of `messages` stands for. */
export function compactedMessageCount(messages: ChatMessage[]): number {
  const first = messages[0];
  if (!first || !isCompactionSummary(first)) return 0;
  return Number.parseInt(first.content.slice(COMPACTION_SUMMARY_PREFIX.length), 10) || 0;
}

/** The summary text itself, for updating it in the next compaction. */
export function compactionSummaryText(message: ChatMessage): string {
  return message.content.slice(message.content.indexOf('\n\n') + 2);
}

export interface CompactionTrigger {
  /** Prompt size, in tokens, from which history is compacted. */
  compactAt: number;
  /** Prompt size from which the summary may be written in the background. */
  prepareAt: number;
}

/** When to compact a chat on a model with `contextWindow` tokens (ADR-0043). */
export function compactionTrigger(
  contextWindow: number,
  config: CompactionConfig,
  reservedOutputTokens = 0,
): CompactionTrigger {
  const ratio =
    contextWindow < SMALL_WINDOW_TOKENS
      ? Math.max(config.threshold, SMALL_WINDOW_THRESHOLD)
      : config.threshold;
  // A large `maxTokens` must not push the trigger to zero on a small window.
  const usable = Math.max(contextWindow - reservedOutputTokens, contextWindow * 0.5);
  const compactAt = Math.floor(
    Math.min(contextWindow * ratio, usable, config.thresholdTokens ?? Infinity),
  );
  return { compactAt, prepareAt: Math.floor(compactAt * PREPARE_RATIO) };
}
