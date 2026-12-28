import { describe, expect, it } from 'vitest';
import { nextVersion, parseCommit, renderEntries, updateChangelog } from './auto-release.mjs';

const parse = (...subjects: string[]) =>
  subjects.map((subject) => parseCommit({ subject })).filter((c) => c !== undefined);

describe('auto-release', () => {
  it('skips commits that do not change the published CLI', () => {
    expect(
      parse(
        'docs: a',
        'test: b',
        'ci(x): c',
        'style: d',
        'chore(release): v2.22.0 changelog (#172)',
      ),
    ).toEqual([]);
  });

  it('releases chores and subjects without a type as a patch', () => {
    expect(nextVersion('2.22.0', parse('chore: update dependencies'))).toBe('2.22.1');
    expect(nextVersion('2.22.0', parse('Update the thing'))).toBe('2.22.1');
  });

  it('picks minor for features and major for breaking changes', () => {
    expect(nextVersion('2.22.3', parse('fix: a', 'feat(cli): b'))).toBe('2.23.0');
    expect(nextVersion('2.22.3', parse('feat: a', 'fix(api)!: b'))).toBe('3.0.0');
    const footer = parseCommit({ subject: 'docs: a', body: 'Text\n\nBREAKING CHANGE: b' });
    expect(nextVersion('2.22.3', [footer!])).toBe('3.0.0');
  });

  it('groups entries and links pull requests', () => {
    expect(renderEntries(parse('fix(mcp): stop <loop> (#9)', 'feat: add x (#8)'))).toBe(
      [
        '### Added',
        '',
        '- Add x ([#8](https://github.com/viantonugroho11/Anvio/pull/8))',
        '',
        '### Fixed',
        '',
        '- **mcp:** stop \\<loop> ([#9](https://github.com/viantonugroho11/Anvio/pull/9))',
      ].join('\n'),
    );
  });

  it('fills an empty Unreleased section from the commits', () => {
    const before = '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n- Old\n';
    expect(updateChangelog(before, '1.0.1', '2026-01-02', parse('fix: a'))).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [1.0.1] - 2026-01-02\n\n### Fixed\n\n- A\n\n## [1.0.0] - 2026-01-01\n\n- Old\n',
    );
  });

  it('keeps text written by hand under Unreleased', () => {
    const before =
      '# Changelog\n\n## [Unreleased]\n\n**By hand.**\n\n## [1.0.0] - 2026-01-01\n\n- Old\n';
    const after = updateChangelog(before, '1.1.0', '2026-01-02', parse('feat: a'));
    expect(after).toContain(
      '## [Unreleased]\n\n## [1.1.0] - 2026-01-02\n\n**By hand.**\n\n## [1.0.0]',
    );
    expect(after).not.toContain('- A');
  });

  it('refuses a version that is already released', () => {
    const before = '## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n';
    expect(() => updateChangelog(before, '1.0.0', '2026-01-02', [])).toThrow('already has 1.0.0');
  });
});
