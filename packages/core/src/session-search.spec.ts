import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './types/common.js';
import { searchSessionMessages } from './session-search.js';

function session(id: string, lastActiveAt: string, ...messages: ChatMessage[]) {
  return { id, agentName: 'assistant', channel: 'telegram', messages, lastActiveAt };
}
const user = (content: string): ChatMessage => ({ role: 'user', content });

describe('searchSessionMessages', () => {
  it('returns several messages of one long chat', () => {
    const hits = searchSessionMessages(
      [session('s1', '2026-12-24', user('grafana A'), user('lunch'), user('grafana B'))],
      'Grafana',
    );
    expect(hits.map((h) => h.snippet)).toEqual(['grafana B', 'grafana A']);
  });

  it('ranks a rare word above filler words', () => {
    const hits = searchSessionMessages(
      [
        session(
          's1',
          '2026-12-24',
          user('grafana mati'),
          ...Array.from({ length: 8 }, () => user('kita bahas ini')),
        ),
      ],
      'kita bahas grafana',
    );
    expect(hits[0]?.snippet).toBe('grafana mati');
  });

  it('shows the text around the match, not the start of the message', () => {
    const [hit] = searchSessionMessages(
      [session('s1', '2026-12-24', user(`${'x '.repeat(500)}needle${' y'.repeat(500)}`))],
      'needle',
    );
    expect(hit?.snippet).toContain('needle');
    expect(hit?.snippet).toMatch(/^….*…$/);
    expect(hit!.snippet.length).toBeLessThan(410);
  });

  it('lists the latest sessions when there are no words to look for', () => {
    const hits = searchSessionMessages(
      [
        session('old', '2026-12-01', user('old')),
        session('empty', '2026-12-25'),
        session('new', '2026-12-24', user('new'), { role: 'assistant', content: 'ok' }),
      ],
      ' ? ',
    );
    expect(hits.map((h) => h.sessionId)).toEqual(['new', 'old']);
    expect(hits[0]?.snippet).toBe('new');
  });

  it('skips tool and system messages', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'grafana' },
      { role: 'tool', content: 'grafana' },
    ];
    expect(searchSessionMessages([session('s1', '2026-12-24', ...messages)], 'grafana')).toEqual(
      [],
    );
  });
});
