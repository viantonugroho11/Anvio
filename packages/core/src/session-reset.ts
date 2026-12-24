import type { SessionStore, StoredSession } from './ports/session-store.port.js';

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
    metadata: { ...old.metadata, agentRunCheckpoint: undefined, vendorSessions: undefined },
  });
  await sessions.update(old.id, {
    channelThread: undefined,
    pendingApproval: undefined,
    status: 'completed',
  });
  return fresh;
}
