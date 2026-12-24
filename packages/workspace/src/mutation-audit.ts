// Append-only log of workspace mutations: `workspace/audit/mutations.jsonl` (ADR-0025).
// Skill entries also carry an id and the files they changed (ADR-0041).

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SkillChange } from '@anvio/core';
import type { TrashablePrimitive } from './trash.js';

export type MutationAction = SkillChange['action'];

/** One file a skill change touched. A missing hash means the file did not exist. */
export interface MutationFile {
  /** Workspace-relative, with `/` separators. */
  path: string;
  /** Full SHA-256; the content is in `audit/blobs/<sha256>`. */
  before?: string;
  after?: string;
  modeBefore?: number;
}

export interface MutationAuditRecord {
  ts: string;
  actor: string;
  primitive: TrashablePrimitive;
  slug: string;
  action: MutationAction;
  hashBefore?: string;
  hashAfter?: string;
  /** Approval request id (or confirm token) that authorized the mutation. */
  approvalId?: string;
  /** Channel + session where the mutation originated. */
  channel?: string;
  sessionId?: string;
  reason?: string;
  /** Set on skill changes that can be rolled back. */
  id?: string;
  files?: MutationFile[];
  /** Links and very large files, whose content is not kept. */
  unrecorded?: string[];
  /** The skill's record in the install manifest, when the change altered it. */
  install?: { before?: unknown; after?: unknown };
  /** The entry this one undid. */
  rollbackOf?: string;
}

export function sha256(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

/** SHA-256 of a string, first 12 chars — matches the audit-log convention. */
export function shortHash(input: string): string {
  return sha256(input).slice(0, 12);
}

export async function appendMutationAudit(
  workspaceRoot: string,
  record: MutationAuditRecord,
): Promise<void> {
  const dir = path.join(workspaceRoot, 'audit');
  await fs.mkdir(dir, { recursive: true });
  const line = JSON.stringify(record) + '\n';
  await fs.appendFile(path.join(dir, 'mutations.jsonl'), line, 'utf-8');
}

export async function readMutationAudit(
  workspaceRoot: string,
  limit = 50,
): Promise<MutationAuditRecord[]> {
  const file = path.join(workspaceRoot, 'audit', 'mutations.jsonl');
  try {
    const raw = await fs.readFile(file, 'utf-8');
    const lines = raw.split('\n').filter((l) => l.trim().length > 0);
    const parsed: MutationAuditRecord[] = [];
    for (const line of lines) {
      try {
        parsed.push(JSON.parse(line) as MutationAuditRecord);
      } catch {
        // skip malformed
      }
    }
    return parsed.slice(-limit);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
