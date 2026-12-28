#!/usr/bin/env node
/**
 * Prepare the next release from the commits on `main` since the last tag.
 *
 *   node scripts/auto-release.mjs [--dry-run]
 *
 * Picks the next version from the commit subjects (Conventional Commits) and
 * moves `## [Unreleased]` in CHANGELOG.md under it. Text written there by hand
 * is used as it is; without any, the entries come from the commit subjects.
 *
 * Prints `version=X.Y.Z`, or `version=` when nothing needs a release. The
 * workflow `.github/workflows/auto-release.yml` commits, tags and publishes.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_URL = 'https://github.com/viantonugroho11/Anvio';

/** These never change what the published CLI does. */
const NO_RELEASE = new Set(['docs', 'test', 'ci', 'style']);

const SECTIONS = ['### ⚠️ Behaviour changes', '### Added', '### Changed', '### Fixed'];

/** One commit as `{ type, scope, breaking, text }`, or undefined when it needs no release. */
export function parseCommit({ subject, body = '' }) {
  const match = subject.match(/^(\w+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/);
  const type = match?.[1].toLowerCase() ?? 'other';
  const scope = match?.[2];
  const breaking = Boolean(match?.[3]) || /^BREAKING[ -]CHANGE:/m.test(body);
  if (type === 'chore' && scope === 'release') return undefined;
  if (NO_RELEASE.has(type) && !breaking) return undefined;
  return { type, scope, breaking, text: match?.[4] ?? subject };
}

export function nextVersion(current, commits) {
  const [major, minor, patch] = current.split('.').map(Number);
  if (commits.some((c) => c.breaking)) return `${major + 1}.0.0`;
  if (commits.some((c) => c.type === 'feat')) return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function section(commit) {
  if (commit.breaking) return SECTIONS[0];
  if (commit.type === 'feat') return SECTIONS[1];
  return commit.type === 'fix' ? SECTIONS[3] : SECTIONS[2];
}

function entry({ scope, text }) {
  const linked = text
    .replace(/</g, '\\<')
    .replace(/\(#(\d+)\)$/, (_, number) => `([#${number}](${REPO_URL}/pull/${number}))`);
  return scope ? `- **${scope}:** ${linked}` : `- ${linked[0].toUpperCase()}${linked.slice(1)}`;
}

export function renderEntries(commits) {
  return SECTIONS.flatMap((title) => {
    const entries = commits.filter((c) => section(c) === title).map(entry);
    return entries.length ? [`${title}\n\n${entries.join('\n')}`] : [];
  }).join('\n\n');
}

export function updateChangelog(changelog, version, date, commits) {
  const heading = '## [Unreleased]\n';
  const start = changelog.indexOf(heading);
  if (start < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]" section');
  if (changelog.includes(`## [${version}]`)) throw new Error(`CHANGELOG.md already has ${version}`);
  const bodyStart = start + heading.length;
  const next = changelog.indexOf('\n## [', bodyStart);
  const bodyEnd = next < 0 ? changelog.length : next + 1;
  const body = changelog.slice(bodyStart, bodyEnd).trim() || renderEntries(commits);
  return `${changelog.slice(0, bodyStart)}\n## [${version}] - ${date}\n\n${body}\n\n${changelog.slice(bodyEnd)}`;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function main() {
  // Pre-releases (v1.2.3-rc.0) do not count as the last release.
  const tag = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', '*-*');
  const commits = git('log', '--first-parent', '--format=%s%x1f%b%x1e', `${tag}..HEAD`)
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [subject, body] = record.split('\x1f');
      return parseCommit({ subject, body });
    })
    .filter(Boolean);
  if (commits.length === 0) {
    console.log('version=');
    return;
  }
  const version = nextVersion(tag.slice(1), commits);
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../CHANGELOG.md');
  const date = new Date().toISOString().slice(0, 10);
  const updated = updateChangelog(readFileSync(file, 'utf8'), version, date, commits);
  if (!process.argv.includes('--dry-run')) writeFileSync(file, updated);
  console.log(`version=${version}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
