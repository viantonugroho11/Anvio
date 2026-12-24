import { describe, expect, it } from 'vitest';
import { lineDiff } from './line-diff.js';

describe('lineDiff', () => {
  it('shows an inserted line alone, with the line before and after it', () => {
    expect(lineDiff('a\nb\nc\nd\ne', 'a\nb\nnew\nc\nd\ne')).toBe('  b\n+ new\n  c');
  });

  it('does not show the end of the file as a line', () => {
    expect(lineDiff('a\nb\n', 'a\nc\n')).toBe('  a\n- b\n+ c');
    expect(lineDiff('a', 'a\n')).toBe('  a\n+ ');
  });

  it('separates changes that are far apart', () => {
    expect(lineDiff('1\n2\n3\n4\n5\n6', 'x\n2\n3\n4\n5\ny')).toBe(
      '- 1\n+ x\n  2\n…\n  5\n- 6\n+ y',
    );
  });

  it('is empty for equal text and handles very long input', () => {
    expect(lineDiff('a', 'a')).toBe('');
    const long = Array.from({ length: 6000 }, (_, i) => `line ${i}`);
    const changed = long.map((l, i) => (i % 2 ? `${l}!` : l));
    expect(lineDiff(long.join('\n'), changed.join('\n'))).toContain('+ line 1!');
  });
});
