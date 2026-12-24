// How often skills are used, and archiving the ones nobody uses — ADR-0041 phase 4.
//
// Counts live in `workspace/audit/skill-usage.json`, not in the skills, so using a
// skill never changes its file.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isLearnedSkill, KeyedSerialQueue, parseFrontmatter, writeFileAtomic } from '@anvio/core';
import { parse as parseYaml } from 'yaml';
import { assertSlug, SkillLedger } from './skill-ledger.js';

const DAY_MS = 86_400_000;
/** Sessions whose skills are remembered for the learning loop. */
const MAX_SESSIONS = 500;

/** Shared by every instance in the process, since each covers a whole workspace. */
const queue = new KeyedSerialQueue();

export interface SkillUsageData {
  /** When counting started; a skill without an entry was not used since then. */
  since: string;
  skills: Record<string, { uses: number; lastUsedAt: string }>;
}

export class SkillUsage {
  private readonly file: string;
  private readonly sessions = new Map<string, Set<string>>();

  constructor(workspaceRoot: string) {
    this.file = path.join(path.resolve(workspaceRoot), 'audit', 'skill-usage.json');
  }

  /** Count one use of each skill. */
  async record(sessionId: string, slugs: string[]): Promise<void> {
    const used = [...new Set(slugs)].filter((slug) => slug && !/^[._]|[/\\]/.test(slug));
    if (used.length === 0) return;
    const session = this.sessions.get(sessionId) ?? new Set();
    for (const slug of used) session.add(slug);
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, session);
    if (this.sessions.size > MAX_SESSIONS) {
      this.sessions.delete(this.sessions.keys().next().value!);
    }

    await queue.run(this.file, async () => {
      const now = new Date().toISOString();
      const data = (await this.read()) ?? { since: now, skills: {} };
      const skills = new Map(Object.entries(data.skills));
      for (const slug of used) {
        skills.set(slug, { uses: (skills.get(slug)?.uses ?? 0) + 1, lastUsedAt: now });
      }
      const next: SkillUsageData = { since: data.since, skills: Object.fromEntries(skills) };
      await writeFileAtomic(this.file, `${JSON.stringify(next, null, 2)}\n`);
    });
  }

  /** Skills a session used since this process started. */
  inSession(sessionId: string): string[] {
    return [...(this.sessions.get(sessionId) ?? [])];
  }

  /** Undefined before the first use, or if the file is damaged; counting then starts over. */
  async read(): Promise<SkillUsageData | undefined> {
    const raw = await readOptional(this.file);
    if (raw === undefined) return undefined;
    try {
      const data = JSON.parse(raw) as SkillUsageData | null;
      const valid = data && !Number.isNaN(Date.parse(data.since)) && isRecord(data.skills);
      return valid ? data : undefined;
    } catch {
      return undefined;
    }
  }
}

export interface UnusedSkill {
  slug: string;
  uses: number;
  /** Missing if it was not used since counting started. */
  lastUsedAt?: string;
}

/**
 * Learned skills that were neither used nor changed for `days`. Skills written by
 * hand, installed, or attached to an agent or goal are never listed.
 */
export async function listUnusedSkills(
  workspaceRoot: string,
  options: { days: number; now?: number },
): Promise<{ since: string | undefined; skills: UnusedSkill[] }> {
  const usage = await new SkillUsage(workspaceRoot).read();
  if (!usage) return { since: undefined, skills: [] };
  const cutoff = (options.now ?? Date.now()) - options.days * DAY_MS;
  const dir = path.join(workspaceRoot, 'skills');
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(ignoreMissing);
  const skills: UnusedSkill[] = [];
  for (const entry of entries ?? []) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || /^[._]/.test(entry.name)) continue;
    const slug = entry.name.slice(0, -'.md'.length);
    const used = Object.hasOwn(usage.skills, slug) ? usage.skills[slug] : undefined;
    const { mtimeMs } = await fs.stat(path.join(dir, entry.name));
    if (Math.max(Date.parse(used?.lastUsedAt ?? usage.since), mtimeMs) > cutoff) continue;
    if (await whyNotArchivable(workspaceRoot, slug)) continue;
    if ((await findReferences(workspaceRoot, slug)).length > 0) continue;
    skills.push({ slug, uses: used?.uses ?? 0, lastUsedAt: used?.lastUsedAt });
  }
  return { since: usage.since, skills: skills.sort((a, b) => a.slug.localeCompare(b.slug)) };
}

/**
 * Move a learned skill to `skills/_archive/`. Logged in the skill ledger, so it can be
 * rolled back. `force` allows it for a skill that an agent or goal still names.
 */
export async function archiveSkill(
  workspaceRoot: string,
  slug: string,
  options: { actor: string; force?: boolean },
): Promise<{ path: string; entryId?: string }> {
  assertSlug(slug);
  const refusal = await whyNotArchivable(workspaceRoot, slug);
  if (refusal) throw new Error(refusal);
  const references = options.force ? [] : await findReferences(workspaceRoot, slug);
  if (references.length > 0) {
    throw new Error(`Skill "${slug}" is still named in ${references.join(', ')}`);
  }
  const dir = path.join(workspaceRoot, 'skills');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const archived = path.join(dir, '_archive', `${slug}-${stamp}.md`);
  const { entryId } = await new SkillLedger(workspaceRoot).record(
    { slug, action: 'archive', actor: options.actor },
    async () => {
      await fs.mkdir(path.dirname(archived), { recursive: true });
      await fs.rename(path.join(dir, `${slug}.md`), archived);
    },
  );
  return { path: archived, entryId };
}

async function whyNotArchivable(root: string, slug: string): Promise<string | undefined> {
  const text = await readOptional(path.join(root, 'skills', `${slug}.md`));
  if (text === undefined) return `Skill not found: skills/${slug}.md`;
  if (!isLearnedSkill(text)) return `Skill "${slug}" was not learned by an agent`;
  const manifest = await readOptional(path.join(root, 'skills/_installed/manifest.yaml'));
  const installed = manifest
    ? (parseYaml(manifest) as { spec?: { installed?: Array<{ slug?: string }> } } | null)
    : null;
  if (installed?.spec?.installed?.some((entry) => entry.slug === slug)) {
    return `Skill "${slug}" was installed`;
  }
  return undefined;
}

/** Agent and goal files that name the skill; they stop working without it. */
async function findReferences(root: string, slug: string): Promise<string[]> {
  const found: string[] = [];
  for (const dir of ['agents', 'goals']) {
    const names = await fs.readdir(path.join(root, dir), { recursive: true }).catch(ignoreMissing);
    for (const name of (names ?? []).sort()) {
      if (!/\.(md|ya?ml)$/.test(name)) continue;
      const file = `${dir}/${name.replace(/\\/g, '/')}`;
      const raw = await readOptional(path.join(root, file));
      if (raw !== undefined && namesSkill(raw, name.endsWith('.md'), slug)) found.push(file);
    }
  }
  return found;
}

function namesSkill(raw: string, markdown: boolean, slug: string): boolean {
  try {
    const data = (markdown ? parseFrontmatter(raw).frontmatter : parseYaml(raw)) as {
      skills?: unknown;
      spec?: { skills?: unknown };
    } | null;
    return [data?.skills, data?.spec?.skills].some((s) => Array.isArray(s) && s.includes(slug));
  } catch {
    return raw.includes(slug); // Unreadable: better to keep the skill.
  }
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readOptional(file: string): Promise<string | undefined> {
  return fs.readFile(file, 'utf-8').catch(ignoreMissing);
}

function ignoreMissing(error: unknown): undefined {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
  throw error;
}
