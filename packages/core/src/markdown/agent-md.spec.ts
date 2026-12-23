import { describe, expect, it } from 'vitest';
import { parseAgentMd } from './agent-md.js';

describe('parseAgentMd (R-07)', () => {
  it('keeps the whole body as instructions, apart from the description', () => {
    const { spec } = parseAgentMd(
      '---\npersona: p\n---\n\n# Reviewer\n\nNever approve untested PRs.\n',
      'r',
    );
    expect(spec.instructions).toBe('# Reviewer\n\nNever approve untested PRs.');
    expect(spec.description).toBe('Reviewer');
    expect(spec.persona).toBe('p');
  });

  it('leaves persona and instructions unset when the file has neither', () => {
    const { spec } = parseAgentMd('---\ndescription: d\n---\n\n', 'r');
    expect(spec.instructions).toBeUndefined();
    expect(spec.persona).toBeUndefined();
  });
});
