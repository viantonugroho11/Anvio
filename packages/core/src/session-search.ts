import type { SessionSearchHit, StoredSession } from './ports/session-store.port.js';

type SearchableSession = Pick<
  StoredSession,
  'id' | 'agentName' | 'channel' | 'messages' | 'lastActiveAt'
>;

const SNIPPET_CHARS = 400;

/** Distinct words of a query, lowercased. `search_tools` stays one word. */
export function searchTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ?? [])];
}

/**
 * Find messages in `sessions` that contain any word of `query`, best first.
 *
 * A question such as "what did we say about grafana yesterday" is mostly filler,
 * so words count for more when few messages contain them and when they are long.
 * Without any words this lists
 * the latest sessions, which is what "what did we talk about last time" needs.
 */
export function searchSessionMessages(
  sessions: SearchableSession[],
  query: string,
  limit = 10,
): SessionSearchHit[] {
  const newestFirst = [...sessions].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  const terms = searchTerms(query);
  if (terms.length === 0) return latestSessions(newestFirst, limit);

  const messages = newestFirst.flatMap((session) =>
    spoken(session)
      .reverse()
      .map((message) => {
        const text = message.content.toLowerCase();
        return { session, message, matched: terms.filter((term) => text.includes(term)) };
      }),
  );
  const weight = new Map(
    terms.map((term) => {
      const count = messages.filter((m) => m.matched.includes(term)).length;
      const rarity = count === 0 ? 0 : Math.log(1 + messages.length / count);
      return [term, rarity * Math.sqrt(term.length)];
    }),
  );

  return messages
    .filter((m) => m.matched.length > 0)
    .map((m) => ({ ...m, score: m.matched.reduce((sum, term) => sum + weight.get(term)!, 0) }))
    .sort((a, b) => b.score - a.score) // stable: equal scores stay newest first
    .slice(0, limit)
    .map(({ session, message, matched }) => {
      const rarest = matched.reduce((a, b) => (weight.get(b)! > weight.get(a)! ? b : a));
      return toHit(session, message, message.content.toLowerCase().indexOf(rarest));
    });
}

function latestSessions(newestFirst: SearchableSession[], limit: number): SessionSearchHit[] {
  return newestFirst
    .flatMap((session) => {
      const last = spoken(session)
        .reverse()
        .find((m) => m.role === 'user');
      return last ? [toHit(session, last, 0)] : [];
    })
    .slice(0, limit);
}

function spoken(session: SearchableSession) {
  return session.messages.filter((m) => m.role === 'user' || m.role === 'assistant');
}

function toHit(
  session: SearchableSession,
  message: StoredSession['messages'][number],
  matchAt: number,
): SessionSearchHit {
  const start = Math.max(0, matchAt - SNIPPET_CHARS / 2);
  const end = start + SNIPPET_CHARS;
  const text = message.content.slice(start, end).trim();
  return {
    sessionId: session.id,
    agentName: session.agentName,
    channel: session.channel,
    role: message.role,
    lastActiveAt: session.lastActiveAt,
    snippet: `${start > 0 ? '…' : ''}${text}${end < message.content.length ? '…' : ''}`,
  };
}
