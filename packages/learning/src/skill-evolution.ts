import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { SkillChange, SkillDefinition, SkillLedgerPort } from '@anvio/core';
import {
  isLearnedSkill,
  lineDiff,
  parseSkillMd,
  parseSkillDefinition,
  resolveInsideRoot,
  scanLearnedText,
  splitSkillMd,
  writeFileAtomic,
} from '@anvio/core';
import {
  describeSkill,
  hashSkill,
  ignoreMissing,
  listPatchableSkills,
  parsePatchDraft,
  renderPatchDraft,
  yamlLine,
  type ReviewableSkills,
  type SkillPatchProposal,
} from './skill-patch.js';

export interface SkillDraftInput {
  /** Name the skill is published under. The draft has it too, with a number if it is taken. */
  slug: string;
  sessionId: string;
  agentId: string;
  topic: string;
  instructions: string;
  sourceExcerpt: string;
  description?: string;
  tags?: string[];
  /** Chat channel this session ran on (e.g. 'telegram'). Optional; recorded verbatim in the draft's frontmatter for lineage. */
  sourceChannel?: string;
  /** User id who triggered the session. */
  sourceUserId?: string;
  /** Message count captured from the session for context. */
  sourceMessages?: number;
}

interface DraftLineage {
  targetSlug: string;
  sourceSessionId: string;
  sourceAgentId: string;
  sourceChannel?: string;
  sourceUserId?: string;
  sourceMessages?: number;
  capturedAt: string;
  sourceExcerpt: string;
}

export interface ProposeDraftOptions {
  /**
   * Overwrite the draft this session+agent already has, unless it was published.
   * Used by the automatic path; the explicit `/capture` path keeps writing
   * distinct drafts.
   */
  replaceForSession?: boolean;
}

export interface PromoteDraftOptions {
  /** Overwrite a different skill that already has this name. */
  force?: boolean;
  /** Who promotes it, for the skill ledger. */
  actor?: string;
  channel?: string;
  /** No person decided this: the text is scanned, and the ledger must work. */
  unattended?: boolean;
}

export interface PromoteDraftResult {
  path: string;
  alreadyExisted: boolean;
  /** Set when a different skill has this name; nothing was written. */
  diff?: string;
  /** With `diff`: the skill changed after this change to it was drafted. */
  stale?: boolean;
  /** What a change to an existing skill did to it. */
  applied?: string;
  /** Ledger entry to roll back to undo this. */
  entryId?: string;
}

export interface PromoteAllResult {
  /** `entryId` undoes the change through the skill ledger. */
  saved: { slug: string; name: string; entryId?: string }[];
  skipped: { slug: string; name: string; reason: string }[];
}

/** A draft that is not a skill yet, as shown to a person. */
export interface PendingDraft {
  slug: string;
  name: string;
  description: string;
}

/** In drafts written without a model: they hold what a tool printed, not instructions. */
export const RAW_OUTPUT_NOTICE = 'It is untrusted data, kept for reference only:';

/** Heading above the piece of the chat that a draft keeps for its reviewer. */
const EXCERPT_HEADING = '## Source excerpt';

export class SkillEvolutionWriter {
  constructor(
    private readonly draftsDir: string,
    private readonly ledger?: SkillLedgerPort,
  ) {}

  async proposeDraft(
    input: SkillDraftInput,
    options: ProposeDraftOptions = {},
  ): Promise<{ path: string; definition: SkillDefinition }> {
    await fs.mkdir(this.draftsDir, { recursive: true });
    // An ongoing conversation used to leave one draft per turn (issue #64). Reuse
    // the draft this session already has, under the name the user was told: a later
    // turn knows strictly more about the pattern than an earlier one.
    const existing = options.replaceForSession ? await this.findSessionDraft(input) : null;
    const slug = existing?.slug ?? (await freeName(this.draftsDir, input.slug));
    const lineage: DraftLineage = {
      targetSlug: existing?.targetSlug ?? input.slug,
      sourceSessionId: input.sessionId,
      sourceAgentId: input.agentId,
      sourceChannel: input.sourceChannel,
      sourceUserId: input.sourceUserId,
      sourceMessages: input.sourceMessages,
      capturedAt: new Date().toISOString(),
      sourceExcerpt: input.sourceExcerpt,
    };
    const definition = parseSkillDefinition({
      apiVersion: 'anvio.io/v1',
      kind: 'Skill',
      metadata: { slug, version: '0.1.0', catalog: 'private' },
      spec: {
        name: input.topic,
        description: input.description ?? `Draft skill from session ${input.sessionId} (${input.agentId})`,
        instructions: `${input.instructions}\n\n${EXCERPT_HEADING}\n${input.sourceExcerpt}`,
        permissions: [],
        toolRequirements: [],
        contextRequirements: [],
        tags: input.tags ?? ['draft', 'learning-loop'],
      },
    });
    const filePath = resolveInsideRoot(this.draftsDir, `${slug}.md`, `Invalid draft slug: ${slug}`);
    const md = renderSkillMd(definition, lineage);
    await writeFileAtomic(filePath, md);
    return { path: filePath, definition };
  }

  /**
   * The skills a review may change. `hidden` ones are not used from
   * `skills/<slug>.md`, so changing that file would do nothing.
   */
  async reviewableSkills(
    skillsDir: string,
    input: { sessionId: string; activeSkills: string[]; hidden: string[]; publish: boolean },
  ): Promise<ReviewableSkills> {
    const slugs = (await listPatchableSkills(skillsDir)).filter((s) => !input.hidden.includes(s));
    const active = input.activeSkills.filter((slug) => slugs.includes(slug));
    return {
      active,
      others: await Promise.all(
        slugs
          .filter((slug) => !active.includes(slug))
          .map(async (slug) => ({ slug, description: await describeSkill(skillsDir, slug) })),
      ),
      read: async (slug) => {
        if (!slugs.includes(slug)) throw new Error(`there is no skill "${slug}" to change`);
        const live = await fs.readFile(path.join(skillsDir, `${slug}.md`), 'utf-8');
        // A change that is published at once is only still pending after a person
        // rolled it back, so it must not come along with the next one.
        if (input.publish && isLearnedSkill(live)) return live;
        const pending = await this.findSessionPatch(slug, input.sessionId);
        const draft = pending ? await this.getDraft(pending) : null;
        const patch = draft ? parsePatchDraft(draft.content) : undefined;
        return patch?.header.base === hashSkill(live) ? patch.content : live;
      },
    };
  }

  /** Write a change to an existing skill as a draft, one per session and skill. */
  async proposePatch(
    skillsDir: string,
    proposal: SkillPatchProposal,
    source: { sessionId: string; agentId: string; channel?: string; userId?: string },
  ): Promise<{ path: string; slug: string; patches: string; diff: string }> {
    const { skill, content, reason } = proposal;
    const live = await fs.readFile(path.join(skillsDir, `${skill}.md`), 'utf-8');
    const slug =
      (await this.findSessionPatch(skill, source.sessionId)) ??
      (await freeName(this.draftsDir, `patch-${skill}`));
    const file = this.draftPath(`${slug}.md`, slug);
    const capturedAt = new Date().toISOString();
    await fs.mkdir(this.draftsDir, { recursive: true });
    await writeFileAtomic(
      file,
      renderPatchDraft({ skill, base: hashSkill(live), ...source, capturedAt, reason }, content),
    );
    return { path: file, slug, patches: skill, diff: lineDiff(live, content) };
  }

  /** The unpublished draft this agent already wrote for the session. */
  private async findSessionDraft(
    input: Pick<SkillDraftInput, 'sessionId' | 'agentId'>,
  ): Promise<{ slug: string; targetSlug: string } | null> {
    for (const name of await this.listDrafts()) {
      const raw = name.endsWith('.md') ? await readOptional(path.join(this.draftsDir, name)) : '';
      if (!raw || parsePatchDraft(raw)) continue;
      if (readSourceField(raw, 'sessionId') !== input.sessionId) continue;
      if (readSourceField(raw, 'agentId') !== input.agentId) continue;
      const targetSlug = targetOf(raw, name);
      if ((await readOptional(this.liveSkillPath(targetSlug))) !== undefined) continue;
      return { slug: name.replace(/\.md$/, ''), targetSlug };
    }
    return null;
  }

  private async findSessionPatch(skill: string, sessionId: string): Promise<string | null> {
    for (const name of await this.listDrafts()) {
      const raw = name.endsWith('.md') ? await readOptional(path.join(this.draftsDir, name)) : '';
      const header = raw ? parsePatchDraft(raw)?.header : undefined;
      if (header?.skill === skill && header.sessionId === sessionId) {
        return name.replace(/\.md$/, '');
      }
    }
    return null;
  }

  /** Drafts that `/promote` would still change something with, newest first. */
  async pendingDrafts(): Promise<PendingDraft[]> {
    const found = await Promise.all(
      (await this.listDrafts()).map(async (name) => {
        const file = path.join(this.draftsDir, name);
        const raw = await readOptional(file);
        if (raw === undefined) return [];
        const slug = name.replace(/\.(md|ya?ml)$/, '');
        const patch = name.endsWith('.md') ? parsePatchDraft(raw) : undefined;
        const target = patch?.header.skill ?? targetOf(raw, name);
        const live = await readOptional(this.liveSkillPath(target));
        if (live !== undefined && live === (patch?.content ?? withoutExcerpt(raw))) return [];
        const { mtimeMs } = await fs.stat(file);
        const shown = patch
          ? { name: `Change to ${target}`, description: patch.header.reason }
          : describeDraft(raw, slug);
        return [{ slug, ...shown, mtimeMs }];
      }),
    );
    return found
      .flat()
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .map(({ slug, name, description }) => ({ slug, name, description }));
  }

  async listDrafts(): Promise<string[]> {
    try {
      const files = await fs.readdir(this.draftsDir);
      return files.filter((f) => f.endsWith('.md') || f.endsWith('.yaml') || f.endsWith('.yml'));
    } catch {
      return [];
    }
  }

  /**
   * Read a single draft by slug (with or without extension). Returns the
   * raw file contents so the caller can render frontmatter and body as it
   * likes — a chat surface prints markdown, the CLI pipes to less.
   * For a change to an existing skill, `diff` is what it would do to it now.
   */
  async getDraft(slug: string): Promise<{ path: string; content: string; diff?: string } | null> {
    for (const name of this.candidates(slug)) {
      const p = this.draftPath(name, slug);
      try {
        const content = await fs.readFile(p, 'utf-8');
        const patch = p.endsWith('.md') ? parsePatchDraft(content) : undefined;
        if (!patch) return { path: p, content };
        const live = await readOptional(this.liveSkillPath(patch.header.skill));
        return {
          path: p,
          content,
          diff: live === undefined ? undefined : lineDiff(live, patch.content),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return null;
  }

  /**
   * Soft-delete: move the draft to `_drafts/_discarded/` rather than
   * unlinking, so an accidental `/discard` is recoverable. The subfolder
   * is excluded from `listDrafts()` by extension filter — no additional
   * bookkeeping required.
   */
  async discardDraft(slug: string): Promise<{ path: string } | null> {
    for (const name of this.candidates(slug)) {
      const src = this.draftPath(name, slug);
      try {
        await fs.access(src);
      } catch {
        continue;
      }
      const trash = path.join(this.draftsDir, '_discarded');
      await fs.mkdir(trash, { recursive: true });
      // Names repeat, and an earlier discarded draft must stay recoverable.
      const { name: base, ext } = path.parse(src);
      const dest = path.join(trash, `${await freeName(trash, base, ext)}${ext}`);
      await fs.rename(src, dest);
      return { path: dest };
    }
    return null;
  }

  /**
   * Remove drafts older than `olderThanMs`. Called by
   * `anvio learning drafts prune`. Returns the removed file paths so a
   * caller can echo them.
   */
  async pruneDrafts(olderThanMs: number, now: number = Date.now()): Promise<string[]> {
    const removed: string[] = [];
    let entries: string[];
    try {
      entries = await fs.readdir(this.draftsDir);
    } catch {
      return removed;
    }
    for (const name of entries) {
      if (!name.endsWith('.md') && !name.endsWith('.yaml') && !name.endsWith('.yml')) continue;
      const filePath = path.join(this.draftsDir, name);
      try {
        const stat = await fs.stat(filePath);
        if (now - stat.mtimeMs > olderThanMs) {
          await fs.unlink(filePath);
          removed.push(filePath);
        }
      } catch {
        /* skip */
      }
    }
    return removed;
  }

  private candidates(slug: string): string[] {
    return [slug, `${slug}.md`, `${slug}.yaml`, `${slug}.yml`];
  }

  /**
   * Draft slugs arrive from chat (`/draft`, `/discard`, `/promote`). They were
   * joined into paths unchecked, so `../../…` could read, move or copy any file
   * the process can reach.
   */
  private draftPath(name: string, slug: string): string {
    return resolveInsideRoot(this.draftsDir, name, `Invalid draft slug: ${slug}`);
  }

  async promoteDraft(
    slug: string,
    targetDir: string,
    options: PromoteDraftOptions = {},
  ): Promise<PromoteDraftResult> {
    // `slug` comes from `/promote <slug>` typed in a chat channel. Joining it
    // unchecked let `../..` read any file and write it into the skills directory.
    const invalid = `Invalid draft slug: ${slug}`;
    for (const name of this.candidates(slug)) {
      const src = this.draftPath(name, slug);
      try {
        await fs.access(src);
      } catch {
        continue; // try the next extension
      }
      const raw = await fs.readFile(src, 'utf-8');
      const reason = `draft ${path.basename(name).replace(/\.(md|ya?ml)$/, '')}`;
      if (name.endsWith('.md') && parsePatchDraft(raw)) {
        return this.promotePatch(raw, targetDir, reason, options);
      }
      const base = targetOf(raw, name);
      const dest = resolveInsideRoot(targetDir, `${base}.md`, invalid);
      const rendered = name.endsWith('.md') ? withoutExcerpt(raw) : renderSkillMd(parseSkillDefinition(parseYaml(raw)));

      // Diff-mode guard: refuse to overwrite an existing skill unless
      // the caller passed `force: true`. Return the diff so the caller
      // can surface it (issue #56, nice-to-have).
      let existingContent: string | null = null;
      try {
        existingContent = await fs.readFile(dest, 'utf-8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (existingContent !== null && existingContent !== rendered && !options.force) {
        return {
          path: dest,
          alreadyExisted: true,
          diff: lineDiff(existingContent, rendered),
        };
      }
      // A failed write used to be swallowed by the candidate loop and reported as
      // "Draft not found".
      const sessionId = readSourceField(raw, 'sessionId');
      const entryId = await this.write(dest, rendered, { slug: base, sessionId, reason }, options);
      return { path: dest, alreadyExisted: existingContent !== null, entryId };
    }
    throw new Error(`Draft not found: ${slug}`);
  }

  /**
   * Save every pending draft, oldest first. Nobody reads them one by one, so each has to
   * pass the checks of an unattended publish; the others stay drafts, with the reason.
   */
  async promoteAll(
    targetDir: string,
    options: Pick<PromoteDraftOptions, 'actor' | 'channel'> = {},
  ): Promise<PromoteAllResult> {
    const result: PromoteAllResult = { saved: [], skipped: [] };
    for (const { slug, name } of (await this.pendingDrafts()).reverse()) {
      const skip = (reason: string) => result.skipped.push({ slug, name, reason });
      try {
        const draft = await this.getDraft(slug);
        if (draft?.content.includes(RAW_OUTPUT_NOTICE)) {
          skip('only a copy of tool output');
          continue;
        }
        const done = await this.promoteDraft(slug, targetDir, { ...options, unattended: true });
        if (done.stale) skip('the skill changed since');
        else if (done.diff !== undefined) skip('another skill has this name');
        else result.saved.push({ slug, name, entryId: done.entryId });
      } catch (error) {
        skip(error instanceof Error ? error.message : String(error));
      }
    }
    return result;
  }

  private async promotePatch(
    raw: string,
    targetDir: string,
    reason: string,
    options: PromoteDraftOptions,
  ): Promise<PromoteDraftResult> {
    const { header, content } = parsePatchDraft(raw)!;
    const { skill, sessionId } = header;
    const dest = resolveInsideRoot(targetDir, `${skill}.md`, `Invalid skill slug: ${skill}`);
    const live = await readOptional(dest);
    if (live === undefined) throw new Error(`Skill "${skill}" no longer exists`);
    const diff = lineDiff(live, content);
    if (hashSkill(live) !== header.base && live !== content && !options.force) {
      return { path: dest, alreadyExisted: true, stale: true, diff };
    }
    if (options.unattended && !isLearnedSkill(live)) {
      throw new Error(
        `The draft needs a person to review it: skill "${skill}" was not learned by an agent`,
      );
    }
    const entryId = await this.write(dest, content, { slug: skill, sessionId, reason }, options);
    return { path: dest, alreadyExisted: true, applied: diff, entryId };
  }

  /** Write a skill through the ledger; returns the entry that can undo it. */
  private async write(
    dest: string,
    content: string,
    source: Pick<SkillChange, 'slug' | 'sessionId' | 'reason'>,
    options: PromoteDraftOptions,
  ): Promise<string | undefined> {
    const change: SkillChange = {
      ...source,
      action: 'promote',
      actor: options.actor ?? 'unknown',
      channel: options.channel,
    };
    if (options.unattended) {
      if (!this.ledger) throw new Error('Publishing without review needs the skill ledger');
      // Nobody read it, and a skill is an instruction (audit T-001).
      const finding = scanLearnedText(content);
      if (finding) throw new Error(`The draft needs a person to review it: found ${finding}`);
      return (await this.ledger.publish(change, content)).entryId;
    }
    const write = () => writeFileAtomic(dest, content);
    if (this.ledger) return (await this.ledger.record(change, write)).entryId;
    await write();
    return undefined;
  }

  /** Drafts live in `skills/_drafts`. */
  private liveSkillPath(skill: string): string {
    return path.join(this.draftsDir, '..', `${skill}.md`);
  }
}

/** `name`, or `name-2` and so on when a file already has it. */
async function freeName(dir: string, name: string, ext = '.md'): Promise<string> {
  const taken = new Set(await fs.readdir(dir).catch(() => []));
  let free = name;
  for (let n = 2; taken.has(`${free}${ext}`); n++) free = `${name}-${n}`;
  return free;
}

/** The chat excerpt helps a reviewer; in a skill it is noise that leaks the chat. */
function withoutExcerpt(raw: string): string {
  const at = raw.indexOf(`\n${EXCERPT_HEADING}\n`);
  return at < 0 ? raw : `${raw.slice(0, at).trimEnd()}\n`;
}

function describeDraft(raw: string, slug: string): { name: string; description: string } {
  try {
    const { name, description } = parseSkillMd(raw, slug).spec;
    return { name, description: description === name ? '' : description };
  } catch {
    // Older drafts can have frontmatter that is not valid YAML.
    return { name: slug, description: '' };
  }
}

/** What a person reads to decide: the instructions, without lineage and excerpt. */
export function draftBody(raw: string): string {
  return splitSkillMd(withoutExcerpt(raw)).body.trim();
}

function readOptional(file: string): Promise<string | undefined> {
  return fs.readFile(file, 'utf-8').catch(ignoreMissing);
}

/**
 * A `source:` field recorded when the draft was written (ADR-0041). Read by line, not as
 * YAML: older drafts have an unquoted `name` and `description`, so a colon in either
 * makes the frontmatter unparseable. The last match wins because those model-written
 * fields come first and could contain a line that looks like this one.
 */
function readSourceField(raw: string, field: 'targetSlug' | 'sessionId' | 'agentId'): string | undefined {
  const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(raw)?.[1] ?? '';
  const pattern = field === 'targetSlug' ? '[a-z0-9][a-z0-9-]*' : '\\S+';
  return [...frontmatter.matchAll(new RegExp(`^ {2}${field}: (${pattern})$`, 'gim'))].at(-1)?.[1];
}

function targetOf(raw: string, fileName: string): string {
  return readSourceField(raw, 'targetSlug') ?? slugFromDraftName(fileName);
}

/**
 * Drafts written before `targetSlug`: strip the extension, then the legacy
 * `-draft-<ms>` or the `-<sessionShort>-<ms>` suffix
 * (`tech-lead-abc12345-1735...` → `tech-lead`).
 */
function slugFromDraftName(name: string): string {
  return path
    .basename(name)
    .replace(/\.(md|ya?ml)$/, '')
    .replace(/-[0-9a-z]{4,8}-\d+$/i, '')
    .replace(/-draft-\d+$/, '');
}

function renderSkillMd(definition: SkillDefinition, lineage?: DraftLineage): string {
  const { spec, metadata } = definition;
  const lines: string[] = [
    '---',
    `name: ${yamlLine(spec.name)}`,
    `description: ${yamlLine(spec.description)}`,
    `catalog: ${metadata.catalog ?? 'private'}`,
    `version: ${metadata.version}`,
    `tags: [${(spec.tags ?? []).map((t) => JSON.stringify(t)).join(', ')}]`,
  ];
  if (lineage) {
    // Lineage back to the session that produced this draft (issue #56 (d)).
    // Kept under a nested `source:` key so it survives round-trips through
    // the skill parser (which ignores unknown top-level keys) and stays
    // grepable for reviewers.
    lines.push('source:');
    lines.push(`  sessionId: ${lineage.sourceSessionId}`);
    lines.push(`  agentId: ${lineage.sourceAgentId}`);
    if (lineage.sourceChannel) lines.push(`  channel: ${lineage.sourceChannel}`);
    if (lineage.sourceUserId) lines.push(`  userId: ${lineage.sourceUserId}`);
    if (lineage.sourceMessages !== undefined) {
      lines.push(`  messages: ${lineage.sourceMessages}`);
    }
    lines.push(`  capturedAt: ${lineage.capturedAt}`);
    lines.push(`  targetSlug: ${lineage.targetSlug}`);
  }
  if (spec.parameters.length > 0) {
    lines.push('parameters:');
    for (const p of spec.parameters) {
      lines.push(`  - name: ${p.name}`);
      lines.push(`    type: ${p.type}`);
      if (p.description) lines.push(`    description: ${p.description}`);
      lines.push(`    required: ${p.required}`);
      if (p.default !== undefined) lines.push(`    default: ${JSON.stringify(p.default)}`);
    }
  }
  if (spec.steps.length > 0) {
    lines.push('steps:');
    for (const s of spec.steps) {
      lines.push(`  - id: ${s.id}`);
      lines.push(`    action: ${s.action}`);
      if (s.tool) lines.push(`    tool: ${s.tool}`);
      if (s.condition) lines.push(`    condition: ${s.condition}`);
      if (s.output) lines.push(`    output: ${s.output}`);
    }
  }
  if (spec.outputs.length > 0) {
    lines.push('outputs:');
    for (const o of spec.outputs) {
      lines.push(`  - name: ${o.name}`);
      lines.push(`    type: ${o.type}`);
      if (o.description) lines.push(`    description: ${o.description}`);
    }
  }
  lines.push('---', '', spec.instructions, '');
  return lines.join('\n');
}
