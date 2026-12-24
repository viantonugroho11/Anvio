import { describe, expect, it } from 'vitest';
import { isLearnedSkill, splitSkillMd } from './skill-md-text.js';

const LEARNED =
  '---\nname: x\nsource:\n  sessionId: s1\n  capturedAt: 2026-01-01T00:00:00Z\n---\n\nDo it.\n';

describe('skill Markdown as text', () => {
  it('splits without touching the frontmatter', () => {
    expect(splitSkillMd(LEARNED).body).toBe('Do it.');
    expect(splitSkillMd(LEARNED).head).toBe(LEARNED.slice(0, LEARNED.indexOf('\n\nDo it')));
    expect(splitSkillMd('Only text\n---\nmore')).toEqual({
      head: '',
      body: 'Only text\n---\nmore',
    });
  });

  it('knows a learned skill by its recorded source, not by what its text says', () => {
    expect(isLearnedSkill(LEARNED)).toBe(true);
    expect(isLearnedSkill('---\nname: x\n---\nsource:\n  sessionId: s\n  capturedAt: y')).toBe(
      false,
    );
    expect(isLearnedSkill('---\nname: x\nsource: https://example.com\n---\nhi')).toBe(false);
  });
});
