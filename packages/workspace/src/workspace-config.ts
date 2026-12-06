// Read, validate and write `anvio.yaml` as text — the dashboard's config editor.
//
// The editor works on the raw YAML rather than on the parsed object, on purpose:
//   - `${ENV_VAR}` references stay references. Writing back the parsed config would
//     bake the expanded values — API keys included — into the file.
//   - Comments and key order survive an edit.
// Validation is the same path `Workspace.open` takes (parse → expand env → zod), so
// a file this module accepts is one the platform will boot with.

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parse as parseYaml } from 'yaml';
import { expandEnvDeep, parseWorkspaceDefinition, writeFileAtomic } from '@anvio/core';

export interface WorkspaceConfigSource {
  path: string;
  /** False when the workspace runs on defaults because no anvio.yaml exists yet. */
  exists: boolean;
  source: string;
  /** sha256 of `source`; a save must name it so a concurrent edit is not overwritten. */
  hash: string;
}

export interface ConfigIssue {
  path: string;
  message: string;
}

export type ConfigValidation = { ok: true } | { ok: false; issues: ConfigIssue[] };

export class WorkspaceConfigConflictError extends Error {
  constructor() {
    super('anvio.yaml changed since it was loaded. Reload it and apply your edit again.');
    this.name = 'WorkspaceConfigConflictError';
  }
}

export class WorkspaceConfigInvalidError extends Error {
  constructor(readonly issues: ConfigIssue[]) {
    super(
      `anvio.yaml is invalid: ${issues.map((i) => `${i.path || '(root)'}: ${i.message}`).join('; ')}`,
    );
    this.name = 'WorkspaceConfigInvalidError';
  }
}

export function workspaceConfigPath(rootDir: string): string {
  return path.join(rootDir, 'anvio.yaml');
}

function hashOf(source: string): string {
  return createHash('sha256').update(source).digest('hex');
}

export async function readWorkspaceConfigSource(rootDir: string): Promise<WorkspaceConfigSource> {
  const file = workspaceConfigPath(rootDir);
  try {
    const source = await fs.readFile(file, 'utf-8');
    return { path: file, exists: true, source, hash: hashOf(source) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { path: file, exists: false, source: '', hash: hashOf('') };
  }
}

function parseSource(source: string): { value?: unknown; issues?: ConfigIssue[] } {
  let raw: unknown;
  try {
    raw = parseYaml(source);
  } catch (error) {
    return {
      issues: [{ path: '', message: error instanceof Error ? error.message : String(error) }],
    };
  }
  try {
    return { value: parseWorkspaceDefinition(expandEnvDeep(raw)) };
  } catch (error) {
    const zodIssues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> })
      .issues;
    if (Array.isArray(zodIssues)) {
      return {
        issues: zodIssues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      };
    }
    return {
      issues: [{ path: '', message: error instanceof Error ? error.message : String(error) }],
    };
  }
}

export function validateWorkspaceConfigSource(source: string): ConfigValidation {
  const { issues } = parseSource(source);
  return issues ? { ok: false, issues } : { ok: true };
}

function authEnabled(value: unknown): boolean {
  return Boolean((value as { spec?: { auth?: { enabled?: boolean } } })?.spec?.auth?.enabled);
}

export interface WriteWorkspaceConfigOptions {
  /** The `hash` from the read the edit started from. */
  expectedHash: string;
  /**
   * Allow a save that turns auth from enabled to disabled. Off by default: the
   * editor is served by the API that auth protects, so one save could open it.
   */
  allowDisablingAuth?: boolean;
}

/**
 * Validate, then replace anvio.yaml atomically. The previous content is kept at
 * `anvio.yaml.bak` so a bad but valid edit can be undone by hand.
 *
 * Takes effect at the next platform start: `Workspace` reads its config once.
 */
export async function writeWorkspaceConfigSource(
  rootDir: string,
  source: string,
  options: WriteWorkspaceConfigOptions,
): Promise<WorkspaceConfigSource> {
  const current = await readWorkspaceConfigSource(rootDir);
  if (current.hash !== options.expectedHash) throw new WorkspaceConfigConflictError();

  const next = parseSource(source);
  if (next.issues) throw new WorkspaceConfigInvalidError(next.issues);

  if (!options.allowDisablingAuth && current.exists) {
    const before = parseSource(current.source);
    if (before.value && authEnabled(before.value) && !authEnabled(next.value)) {
      throw new WorkspaceConfigInvalidError([
        {
          path: 'spec.auth.enabled',
          message:
            'Disabling auth from the dashboard is refused. Edit anvio.yaml on disk to do it.',
        },
      ]);
    }
  }

  const file = workspaceConfigPath(rootDir);
  if (current.exists) await writeFileAtomic(`${file}.bak`, current.source);
  await writeFileAtomic(file, source);
  return { path: file, exists: true, source, hash: hashOf(source) };
}
