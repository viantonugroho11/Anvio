'use server';

import { revalidatePath } from 'next/cache';
import { apiSend, type ConfigIssue } from '@/lib/api';

export interface ConfigActionResult {
  ok: boolean;
  message: string;
  issues: ConfigIssue[];
  /** New file hash after a successful save, so the next save is not a conflict. */
  hash?: string;
}

function failure(error: unknown, fallback: string): ConfigActionResult {
  return { ok: false, message: error instanceof Error ? error.message : fallback, issues: [] };
}

/** Server actions so the API token never reaches the browser (see providers/actions.ts). */
export async function validateConfig(source: string): Promise<ConfigActionResult> {
  try {
    const result = await apiSend<{ ok: boolean; issues: ConfigIssue[] }>('/config/validate', {
      source,
    });
    return result.ok
      ? { ok: true, message: 'Valid. The platform will accept this file.', issues: [] }
      : { ok: false, message: `${result.issues.length} problem(s) found.`, issues: result.issues };
  } catch (error) {
    return failure(error, 'Validation failed.');
  }
}

export async function saveConfig(source: string, hash: string): Promise<ConfigActionResult> {
  // Validate first: a 422 from PUT carries the same issues, but apiSend flattens
  // error bodies to a message, and the editor wants the per-path list.
  const check = await validateConfig(source);
  if (!check.ok) return check;

  try {
    const saved = await apiSend<{ hash: string }>('/config', { source, hash }, 'PUT');
    revalidatePath('/settings/config');
    return {
      ok: true,
      message:
        'Saved. Restart Anvio (API / gateway) for the change to take effect. Previous file kept as anvio.yaml.bak.',
      issues: [],
      hash: saved.hash,
    };
  } catch (error) {
    return failure(error, 'Save failed.');
  }
}
