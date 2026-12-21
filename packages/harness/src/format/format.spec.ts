import { describe, expect, it } from 'vitest';
import { formatForChannel } from './index.js';

describe('formatForChannel', () => {
  const md = '# Title\n\n**bold** and `code` and *em*';

  it('telegram: emits legacy Markdown, never HTML (adapter sends parse_mode Markdown, #130)', () => {
    const out = formatForChannel('telegram', md);
    expect(out).not.toMatch(/<\/?(b|i|code|pre)>/);
    expect(out).toContain('*bold*'); // ** -> *
    expect(out).toContain('`code`'); // code preserved
    expect(out).toContain('*Title*'); // heading -> bold
  });

  it('slack: emits mrkdwn (matches the mrkdwn block it is sent in)', () => {
    const out = formatForChannel('slack', md);
    expect(out).toContain('*bold*');
    expect(out).toContain('`code`');
    expect(out).toContain('*Title*');
  });

  it('discord / unknown: strips markdown to plain text', () => {
    expect(formatForChannel('discord', md)).not.toContain('**');
    expect(formatForChannel('discord', md)).not.toContain('#');
    expect(formatForChannel('email', '**x** `y`')).toBe('x y');
  });

  it('telegram: passes [text](url) links through unchanged', () => {
    expect(formatForChannel('telegram', '[docs](https://x.dev)')).toBe('[docs](https://x.dev)');
  });
});
