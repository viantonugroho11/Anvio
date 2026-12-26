import type { SessionStore, StoredSession } from './ports/session-store.port.js';

/** Session metadata key: tool calls since the last skill review (ADR-0041). */
export const SKILL_REVIEW_COUNT_KEY = 'skillReviewToolCount';
/** Session metadata key: user turns since the last memory review. */
export const MEMORY_REVIEW_COUNT_KEY = 'memoryReviewTurnCount';

/** Session metadata key: what a person approved for the rest of the session. */
export const APPROVED_TOOLS_KEY = 'approvedTools';

/**
 * Give a chat thread a new, empty session and return it.
 *
 * A new id is what makes it a fresh start: the runtime's short-term history and a
 * vendor's own transcript are both tied to the old one. The old session keeps its
 * messages, so `session_search` still finds them. It only lets go of the thread, so
 * a reply that is still being written for it is stored but no longer delivered.
 */
export async function resetSession(
  sessions: SessionStore,
  sessionId: string,
): Promise<StoredSession | null> {
  const old = await sessions.get(sessionId);
  if (!old) return null;

  const fresh = await sessions.create({
    userId: old.userId,
    agentName: old.agentName,
    channel: old.channel,
    channelThread: old.channelThread,
    messages: [],
    status: 'idle',
    detached: old.detached,
    // The rest belongs to the thread, such as a remote binding or a chosen provider.
    metadata: {
      ...old.metadata,
      agentRunCheckpoint: undefined,
      vendorSessions: undefined,
      [APPROVED_TOOLS_KEY]: undefined,
      // These count work in the old chat, which is still reviewed on its own.
      [SKILL_REVIEW_COUNT_KEY]: undefined,
      [MEMORY_REVIEW_COUNT_KEY]: undefined,
    },
  });
  await sessions.update(old.id, {
    channelThread: undefined,
    pendingApproval: undefined,
    status: 'completed',
  });
  return fresh;
}
