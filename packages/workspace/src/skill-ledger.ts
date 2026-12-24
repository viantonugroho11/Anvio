// Skill ledger — ADR-0041 phase 2.
//
// Skill changes are logged in the mutation audit together with the content they
// replaced, so any of them can be rolled back. Content is stored once per hash in
// `workspace/audit/blobs/<sha256>`.

import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  KeyedSerialQueue,
  lineDiff,
  resolveRealInsideRoot,
  writeFileAtomic,
  type SkillChange,
  type SkillLedgerPort,
} from '@anvio/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  appendMutationAudit,
  readMutationAudit,
  sha256,
  type MutationAuditRecord,
  type MutationFile,
} from './mutation-audit.js';

const FLAT_EXTENSIONS = ['.md', '.yaml', '.yml', '.json'];
const INSTALL_MANIFEST = 'skills/_installed/manifest.yaml';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BLOB_BYTES = 50 * 1024 * 1024;
/** Copies this new may belong to a change another process has not logged yet. */
const BLOB_GRACE_MS = 3600_000;

/** Shared by every ledger in the process, since each covers a whole workspace. */
const queue = new KeyedSerialQueue();

interface FileState {
  hash: string;
  mode: number;
  data: Buffer;
}

interface SkillState {
  files: Map<string, FileState>;
  unrecorded: string[];
  install?: unknown;
}

export interface SkillLedgerOptions {
  /** Oldest copies are dropped above this total. */
  maxBlobBytes?: number;
  warn?: (message: string, error: unknown) => void;
}

export interface SkillRollbackOptions {
  actor: string;
  channel?: string;
  sessionId?: string;
  /** Roll back even if the skill changed since. */
  force?: boolean;
}

export interface SkillRollbackResult {
  /** `conflict`: the skill changed since that entry, and nothing was written. */
  status: 'restored' | 'conflict' | 'unchanged';
  slug: string;
  /** From the current content to what the rollback would write. */
  diff?: string;
  /** Id of the rollback itself, which can be rolled back too. */
  entryId?: string;
}

export class SkillLedger implements SkillLedgerPort {
  private readonly root: string;
  private readonly maxBlobBytes: number;
  private readonly warn: (message: string, error: unknown) => void;

  constructor(workspaceRoot: string, options: SkillLedgerOptions = {}) {
    this.root = path.resolve(workspaceRoot);
    this.maxBlobBytes = options.maxBlobBytes ?? MAX_BLOB_BYTES;
    this.warn =
      options.warn ??
      ((message, error) =>
        console.warn(message, error instanceof Error ? error.message : String(error)));
  }

  record<T>(
    change: SkillChange,
    apply: () => Promise<T>,
  ): Promise<{ result: T; entryId?: string }> {
    return queue.run(this.root, () => this.recordNow(change, apply));
  }

  publish(change: SkillChange, content: string): Promise<{ entryId?: string }> {
    return queue.run(this.root, async () => {
      const file = `skills/${assertSlug(change.slug)}.md`;
      const before = await this.snapshot(change.slug);
      const data = Buffer.from(content, 'utf-8');
      const old = before.files.get(file);
      const after: SkillState = { ...before, files: new Map(before.files) };
      after.files.set(file, { hash: sha256(data), mode: old?.mode ?? 0o644, data });

      const entryId = await this.log(change, before, after);
      try {
        await writeFileAtomic(await this.inSkills(file), content);
      } catch (error) {
        // The entry came first, so say that its change did not happen.
        await this.log({ ...change, action: 'rollback' }, after, before, entryId).catch(
          (logError: unknown) => this.warn(`[skills] entry ${entryId} was not applied:`, logError),
        );
        throw error;
      }
      await this.dropOldBlobs();
      return { entryId };
    });
  }

  /** Changes to one skill or to all of them, newest first. */
  async history(slug?: string, limit = 20): Promise<MutationAuditRecord[]> {
    const records = await readMutationAudit(this.root, Infinity);
    return records
      .filter((r) => r.primitive === 'skill' && (slug === undefined || r.slug === slug))
      .slice(-limit)
      .reverse();
  }

  /** Put the files changed by one entry back to what they were before it. */
  rollback(id: string, options: SkillRollbackOptions): Promise<SkillRollbackResult> {
    return queue.run(this.root, async () => {
      const entry = (await this.history(undefined, Infinity)).find((r) => r.id === id);
      if (!entry?.files) throw new Error(`No skill change with id "${id}" can be rolled back`);
      if (entry.unrecorded?.length) {
        throw new Error(
          `Cannot roll back ${id}: these files were not stored: ${entry.unrecorded.join(', ')}`,
        );
      }

      // Everything is read and checked before the first write. The log is a plain
      // file, so its paths and hashes are not trusted either.
      const slug = assertSlug(entry.slug);
      const steps = await Promise.all(
        entry.files.map(async (file) => {
          if (!belongsTo(slug, file.path)) {
            throw new Error(`Cannot roll back ${id}: ${file.path} is outside skill "${slug}"`);
          }
          const target = await this.inSkills(file.path);
          const content = file.before === undefined ? undefined : await this.readBlob(file.before);
          return { file, target, content, current: await readOptional(target) };
        }),
      );
      const hashOf = (data?: Buffer) => (data === undefined ? undefined : sha256(data));
      if (steps.every((s) => hashOf(s.current) === s.file.before)) {
        return { status: 'unchanged', slug };
      }
      if (!options.force && steps.some((s) => hashOf(s.current) !== s.file.after)) {
        const diff = steps
          .filter((s) => hashOf(s.current) !== s.file.before)
          .map((s) => `${s.file.path}\n${diffOf(s.current, s.content)}`)
          .join('\n\n');
        return { status: 'conflict', slug, diff };
      }

      const { entryId } = await this.recordNow(
        {
          slug,
          action: 'rollback',
          actor: options.actor,
          channel: options.channel,
          sessionId: options.sessionId,
        },
        async () => {
          for (const { file, target, content } of steps) {
            if (content === undefined) {
              await fs.rm(target, { force: true });
              await this.removeEmptyParents(target);
            } else {
              await writeFileAtomic(target, content);
              if (file.modeBefore !== undefined) await fs.chmod(target, file.modeBefore);
            }
          }
          if (entry.install) await this.writeInstall(slug, entry.install.before);
        },
        id,
      );
      return { status: 'restored', slug, entryId };
    });
  }

  private async recordNow<T>(
    change: SkillChange,
    apply: () => Promise<T>,
    rollbackOf?: string,
  ): Promise<{ result: T; entryId?: string }> {
    let before: SkillState | undefined;
    try {
      before = await this.snapshot(change.slug);
    } catch (error) {
      this.warn(`[skills] this change to "${change.slug}" cannot be rolled back:`, error);
    }
    const finish = async (): Promise<string | undefined> => {
      if (!before) return undefined;
      try {
        const id = await this.log(change, before, await this.snapshot(change.slug), rollbackOf);
        await this.dropOldBlobs();
        return id;
      } catch (error) {
        this.warn(`[skills] this change to "${change.slug}" cannot be rolled back:`, error);
        return undefined;
      }
    };
    let result: T;
    try {
      result = await apply();
    } catch (error) {
      // It may have stopped halfway; what it did change is still logged.
      await finish();
      throw error;
    }
    return { result, entryId: await finish() };
  }

  /** Store the replaced and new content, then append the entry. */
  private async log(
    change: SkillChange,
    before: SkillState,
    after: SkillState,
    rollbackOf?: string,
  ): Promise<string | undefined> {
    const files: MutationFile[] = [];
    for (const file of new Set([...before.files.keys(), ...after.files.keys()])) {
      const old = before.files.get(file);
      const now = after.files.get(file);
      if (old?.hash === now?.hash) continue;
      if (old) await this.writeBlob(old);
      if (now) await this.writeBlob(now);
      files.push({ path: file, before: old?.hash, after: now?.hash, modeBefore: old?.mode });
    }
    const unrecorded = [...new Set([...before.unrecorded, ...after.unrecorded])];
    const id = files.length > 0 ? randomBytes(5).toString('hex') : undefined;
    const only = files.length === 1 ? files[0] : undefined;
    const installChanged = JSON.stringify(before.install) !== JSON.stringify(after.install);
    await appendMutationAudit(this.root, {
      ts: new Date().toISOString(),
      actor: change.actor,
      primitive: 'skill',
      slug: change.slug,
      action: change.action,
      hashBefore: only?.before?.slice(0, 12),
      hashAfter: only?.after?.slice(0, 12),
      approvalId: change.approvalId,
      channel: change.channel,
      sessionId: change.sessionId,
      reason: change.reason,
      ...(id ? { id, files } : {}),
      ...(id && unrecorded.length > 0 ? { unrecorded } : {}),
      ...(id && installChanged
        ? { install: { before: before.install, after: after.install } }
        : {}),
      rollbackOf,
    });
    return id;
  }

  /** Every file of a skill: `skills/<slug>.*` and all of `skills/<slug>/`. */
  private async snapshot(slug: string): Promise<SkillState> {
    assertSlug(slug);
    const state: SkillState = { files: new Map(), unrecorded: [] };
    const visit = async (relative: string): Promise<void> => {
      const absolute = path.join(this.root, relative);
      const stat = await fs.lstat(absolute).catch(ignoreMissing);
      if (!stat) return;
      if (stat.isDirectory()) {
        for (const name of (await fs.readdir(absolute)).sort()) await visit(`${relative}/${name}`);
      } else if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
        state.unrecorded.push(relative);
      } else {
        const data = await fs.readFile(absolute);
        state.files.set(relative, { hash: sha256(data), mode: stat.mode & 0o777, data });
      }
    };
    for (const ext of FLAT_EXTENSIONS) await visit(`skills/${slug}${ext}`);
    await visit(`skills/${slug}`);
    state.install = (await this.readInstalls())?.list.find((entry) => entry.slug === slug);
    return state;
  }

  private async readInstalls(): Promise<
    { manifest: { spec: { installed: unknown } }; list: Array<{ slug?: unknown }> } | undefined
  > {
    const raw = await readOptional(path.join(this.root, INSTALL_MANIFEST));
    if (!raw) return undefined;
    const manifest = parseYaml(raw.toString('utf-8')) as { spec: { installed: unknown } } | null;
    const list = manifest?.spec?.installed;
    return manifest && Array.isArray(list) ? { manifest, list } : undefined;
  }

  private async writeInstall(slug: string, install: unknown): Promise<void> {
    const installs = await this.readInstalls();
    if (!installs) return;
    const others = installs.list.filter((entry) => entry.slug !== slug);
    installs.manifest.spec.installed = install === undefined ? others : [...others, install];
    await writeFileAtomic(path.join(this.root, INSTALL_MANIFEST), stringifyYaml(installs.manifest));
  }

  /** Absolute path, refusing links that lead out of the skills folder. */
  private async inSkills(relative: string): Promise<string> {
    const skills = path.join(this.root, 'skills');
    // Links can only be resolved for a folder that exists.
    await fs.mkdir(skills, { recursive: true });
    return resolveRealInsideRoot(
      skills,
      relative.slice('skills/'.length),
      `${relative} is outside the skills folder`,
    );
  }

  private async removeEmptyParents(file: string): Promise<void> {
    const top = path.join(this.root, 'skills');
    for (let dir = path.dirname(file); dir !== top; dir = path.dirname(dir)) {
      try {
        await fs.rmdir(dir);
      } catch {
        return; // Not empty, or already gone.
      }
    }
  }

  private blobPath(hash: string): string {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`Invalid content hash: ${hash}`);
    return path.join(this.root, 'audit', 'blobs', hash);
  }

  private async writeBlob({ hash, data }: FileState): Promise<void> {
    const file = this.blobPath(hash);
    const existing = await readOptional(file);
    if (existing && sha256(existing) === hash) {
      // In use again, so it counts as new for the cleanup.
      await fs.utimes(file, new Date(), new Date());
    } else {
      await writeFileAtomic(file, data);
    }
  }

  private async readBlob(hash: string): Promise<Buffer> {
    const data = await readOptional(this.blobPath(hash));
    if (!data) throw new Error(`The old content (${hash.slice(0, 12)}) is no longer stored`);
    if (sha256(data) !== hash) {
      throw new Error(`The stored content of ${hash.slice(0, 12)} does not match its hash`);
    }
    return data;
  }

  /**
   * Keep the copies the newest entries need, up to the size limit. The log itself is
   * never trimmed: it also covers other primitives, and it stays small.
   */
  private async dropOldBlobs(): Promise<void> {
    try {
      const dir = path.join(this.root, 'audit', 'blobs');
      const blobs = new Map<string, { size: number; mtimeMs: number }>();
      let total = 0;
      for (const name of (await fs.readdir(dir).catch(ignoreMissing)) ?? []) {
        const stat = await fs.stat(path.join(dir, name)).catch(ignoreMissing);
        if (!stat) continue;
        blobs.set(name, stat);
        total += stat.size;
      }
      if (total <= this.maxBlobBytes) return;

      let kept = 0;
      for (const entry of await this.history(undefined, Infinity)) {
        const hashes = new Set((entry.files ?? []).flatMap((f) => [f.before, f.after]));
        for (const hash of hashes) {
          const blob = hash === undefined ? undefined : blobs.get(hash);
          if (!blob) continue;
          kept += blob.size;
          if (kept <= this.maxBlobBytes) blobs.delete(hash!);
        }
        if (kept > this.maxBlobBytes) break;
      }
      for (const [name, { mtimeMs }] of blobs) {
        if (Date.now() - mtimeMs > BLOB_GRACE_MS)
          await fs.rm(path.join(dir, name), { force: true });
      }
    } catch (error) {
      this.warn('[skills] could not clean up old skill copies:', error);
    }
  }
}

/** One line per entry, for the CLI and chat. */
export function formatSkillHistory(entries: MutationAuditRecord[]): string {
  return entries
    .map((e) =>
      [
        (e.id ?? '-').padEnd(10),
        e.ts.slice(0, 16).replace('T', ' '),
        e.action.padEnd(8),
        e.slug,
        `by ${e.actor}`,
        ...(e.rollbackOf ? [`(undid ${e.rollbackOf})`] : []),
        ...(e.reason ? [`(${e.reason})`] : []),
      ].join('  '),
    )
    .join('\n');
}

/** `_drafts` and `_installed` live next to the skills and are not skills. */
export function assertSlug(slug: string): string {
  if (!slug || /^[._]|[/\\]/.test(slug)) throw new Error(`Invalid skill slug: ${slug}`);
  return slug;
}

function belongsTo(slug: string, file: string): boolean {
  if (FLAT_EXTENSIONS.some((ext) => file === `skills/${slug}${ext}`)) return true;
  return (
    file.startsWith(`skills/${slug}/`) &&
    file.split(/[/\\]/).every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function diffOf(current: Buffer | undefined, next: Buffer | undefined): string {
  if ([current, next].some((data) => data?.includes(0))) return '(binary file)';
  if (current === undefined) return `(would be created)\n${lineDiff('', next!.toString('utf-8'))}`;
  if (next === undefined) return '(would be deleted)';
  return lineDiff(current.toString('utf-8'), next.toString('utf-8'));
}

async function readOptional(file: string): Promise<Buffer | undefined> {
  return fs.readFile(file).catch(ignoreMissing);
}

function ignoreMissing(error: unknown): undefined {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
  throw error;
}
