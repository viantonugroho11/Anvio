import { isCompactionSummary, type ChatMessage } from '@anvio/core';

/** Tool results sent back as user messages by the fenced-block tool loop. */
const PARSED_TOOL_RESULT = /^Tool \S+ (?:result|failed):\n/;

/**
 * The messages of `next` that are new since `previous` was stored, limited to
 * user and assistant text worth recalling later.
 *
 * `storeConversation` used to copy the last two messages of every write into
 * long-term memory. A turn that failed and was retried, or a turn paused for
 * approval, re-stored messages already there, and in tool turns the "last two"
 * were a tool result and the answer rather than the question and the answer
 * (audit CQ-021). The runtime always writes the previous history followed by the
 * new turn, so the new part is whatever follows the longest common prefix.
 *
 * After a compaction (ADR-0043) the history starts with a summary followed by the
 * end of the previous one, so the comparison starts where that end begins.
 */
export function newConversationEntries(
  previous: ChatMessage[],
  next: ChatMessage[],
): ChatMessage[] {
  let common = commonLength(previous, next);
  if (common === 0 && isCompactionSummary(next[0])) {
    const kept = next.slice(1);
    for (let start = 0; start < previous.length; start++) {
      const tail = previous.slice(start);
      if (commonLength(tail, kept) === tail.length) {
        common = tail.length + 1;
        break;
      }
    }
  }
  return next
    .slice(common)
    .filter(
      (m) =>
        !isCompactionSummary(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        m.content.trim() !== '' &&
        !(m.role === 'user' && PARSED_TOOL_RESULT.test(m.content)),
    );
}

function commonLength(a: ChatMessage[], b: ChatMessage[]): number {
  let common = 0;
  while (
    common < a.length &&
    common < b.length &&
    a[common]!.role === b[common]!.role &&
    a[common]!.content === b[common]!.content
  ) {
    common++;
  }
  return common;
}
