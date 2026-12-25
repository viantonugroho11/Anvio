import { describe, expect, it } from 'vitest';
import { renderLearningGuidance } from './learning-guidance.js';

const evolution = { allowAutoUpdate: true, captureOn: 'auto', requireApproval: true } as const;
const ITSELF = 'into a skill by itself';
const NOT_ITSELF = 'does not turn chats into skills by itself';

describe('renderLearningGuidance', () => {
  it('names the tool-call limit, /capture and /promote by default', () => {
    const text = renderLearningGuidance(undefined, 10);
    expect(text).toContain('after about 10 tool calls');
    expect(text).toContain('/capture');
    expect(text).toContain('/promote <slug>');
  });

  it.each([
    ['evolution is off', { ...evolution, allowAutoUpdate: false }, 10],
    ['only /capture starts a review', { ...evolution, captureOn: 'mention' as const }, 10],
    ['capture is manual', { ...evolution, captureOn: 'manual' as const }, 10],
    ['the interval is 0', evolution, 0],
  ])('promises nothing automatic when %s', (_case, soul, interval) => {
    const text = renderLearningGuidance(soul, interval);
    expect(text).toContain(NOT_ITSELF);
    expect(text).not.toContain(ITSELF);
  });

  it('does not mention tool calls when every quiet chat is reviewed', () => {
    const text = renderLearningGuidance({ ...evolution, captureOn: 'always' }, 10);
    expect(text).toContain('whenever a chat goes quiet');
    expect(text).not.toContain('tool calls');
  });

  it('says that skills_list has no drafts, so an empty list proves nothing', () => {
    expect(renderLearningGuidance(undefined, 10)).toMatch(/Drafts are not in skills_list/);
  });

  it('says when skills are published without review', () => {
    const open = { ...evolution, requireApproval: false };
    expect(renderLearningGuidance(open, 10)).toContain('published at once');
    expect(renderLearningGuidance({ ...open, allowAutoUpdate: false }, 10)).not.toContain(
      'published at once',
    );
  });
});
