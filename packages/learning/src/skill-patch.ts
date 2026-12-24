// Changes to existing skills — ADR-0041 phase 4.
//
// A patch draft is one file: a short `patch:` header, then the whole skill as it
// would become. Only `skills/<slug>.md` can be changed, and only the text after
// its frontmatter.

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter, splitSkillMd } from '@anvio/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface SkillEdit {
  find: string;
  replace: string;
}

/** A change the review proposes, already applied to the text it was shown. */
export interface SkillPatchProposal {
  skill: string;
  content: string;
  reason: string;
}

export interface SkillPatchHeader {
  skill: string;
  /** SHA-256 of the skill this change was based on. */
  base: string;
  sessionId: string;
  agentId: string;
  channel?: string;
  userId?: string;
  capturedAt: string;
  reason: string;
}

/** The skills a review may change. */
export interface ReviewableSkills {
  /** In use during the session; shown in full. */
  active: string[];
  others: Array<{ slug: string; description: string }>;
  /** Current file, or with the change this session already proposed. */
  read(slug: string): Promise<string>;
}

const SKILL_SLUG = /^[a-z0-9][a-z0-9._-]*$/i;

export function hashSkill(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** One line, quoted where YAML needs it. */
export function yamlLine(value: string): string {
  return stringifyYaml(value.replace(/\s+/g, ' ').trim(), { lineWidth: 0 }).trim();
}

export function renderPatchDraft(header: SkillPatchHeader, content: string): string {
  const fields = Object.entries(header)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `  ${key}: ${yamlLine(String(value))}\n`);
  return `---\npatch:\n${fields.join('')}---\n${content}`;
}

/** Undefined for an ordinary draft, which is a new skill. */
export function parsePatchDraft(
  raw: string,
): { header: SkillPatchHeader; content: string } | undefined {
  const match = /^---\n(patch:\n(?: {2}.*\n)+)---\n/.exec(raw);
  if (!match) return undefined;
  const header = (parseYaml(match[1]!) as { patch: SkillPatchHeader }).patch;
  if (typeof header.skill !== 'string' || !SKILL_SLUG.test(header.skill)) {
    throw new Error('The draft does not name a valid skill to change');
  }
  return { header, content: raw.slice(match[0].length) };
}

/** Apply edits to the text of a skill. Throws a message the model can act on. */
export function applySkillEdits(text: string, edits: SkillEdit[]): string {
  const { head, body } = splitSkillMd(text);
  let next = body;
  for (const { find, replace } of edits) {
    const found = find ? next.split(find).length - 1 : 0;
    if (found !== 1) {
      throw new Error(`"${find}" was found ${found} times; it must match exactly once`);
    }
    next = next.replace(find, () => replace);
  }
  if (next === body) throw new Error('the edits change nothing');
  if (!next.trim()) throw new Error('the edits leave the skill empty');
  const at = text.indexOf(body, head.length);
  const result = text.slice(0, at) + next + text.slice(at + body.length);
  if (splitSkillMd(result).head !== head) throw new Error('the edits may not add frontmatter');
  return result;
}

/** Slugs of `skills/<slug>.md`, without links, `_drafts` and the like. */
export async function listPatchableSkills(skillsDir: string): Promise<string[]> {
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(ignoreMissing);
  return (entries ?? [])
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name.slice(0, -'.md'.length))
    .filter((slug) => SKILL_SLUG.test(slug))
    .sort();
}

export async function describeSkill(skillsDir: string, slug: string): Promise<string> {
  try {
    const raw = await fs.readFile(path.join(skillsDir, `${slug}.md`), 'utf-8');
    const { description } = parseFrontmatter<{ description?: unknown }>(raw).frontmatter;
    return typeof description === 'string' ? description : '';
  } catch {
    return ''; // Listed without a description.
  }
}

export function ignoreMissing(error: unknown): undefined {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
  throw error;
}
