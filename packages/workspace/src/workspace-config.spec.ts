import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readWorkspaceConfigSource,
  validateWorkspaceConfigSource,
  writeWorkspaceConfigSource,
  WorkspaceConfigConflictError,
  WorkspaceConfigInvalidError,
} from './workspace-config.js';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-config-'));
  dirs.push(dir);
  return dir;
}

const VALID = 'apiVersion: anvio.io/v1\nkind: Workspace\nmetadata:\n  name: demo\nspec: {}\n';

describe('workspace config editor', () => {
  it('reads a missing file as empty, not as an error', async () => {
    const config = await readWorkspaceConfigSource(await tempDir());
    expect(config.exists).toBe(false);
    expect(config.source).toBe('');
  });

  it('reports YAML and schema problems with a path', () => {
    expect(validateWorkspaceConfigSource('spec: [broken').ok).toBe(false);
    const result = validateWorkspaceConfigSource(
      'apiVersion: anvio.io/v1\nkind: Nope\nmetadata: {}\nspec: {}\n',
    );
    expect(result).toMatchObject({
      ok: false,
      issues: [expect.objectContaining({ path: 'kind' })],
    });
    expect(validateWorkspaceConfigSource(VALID)).toEqual({ ok: true });
  });

  it('writes valid config, keeps a backup, and leaves ${ENV} references unexpanded', async () => {
    const dir = await tempDir();
    await fs.writeFile(path.join(dir, 'anvio.yaml'), VALID);
    const before = await readWorkspaceConfigSource(dir);
    const next = VALID.replace('name: demo', 'name: ${ANVIO_TEST_NAME:-demo}');

    await writeWorkspaceConfigSource(dir, next, { expectedHash: before.hash });

    expect(await fs.readFile(path.join(dir, 'anvio.yaml'), 'utf-8')).toBe(next);
    expect(await fs.readFile(path.join(dir, 'anvio.yaml.bak'), 'utf-8')).toBe(VALID);
  });

  it('refuses a stale hash and an invalid file without touching disk', async () => {
    const dir = await tempDir();
    await fs.writeFile(path.join(dir, 'anvio.yaml'), VALID);
    const { hash } = await readWorkspaceConfigSource(dir);

    await expect(
      writeWorkspaceConfigSource(dir, VALID, { expectedHash: 'stale' }),
    ).rejects.toBeInstanceOf(WorkspaceConfigConflictError);
    await expect(
      writeWorkspaceConfigSource(dir, 'kind: Nope', { expectedHash: hash }),
    ).rejects.toBeInstanceOf(WorkspaceConfigInvalidError);
    expect(await fs.readFile(path.join(dir, 'anvio.yaml'), 'utf-8')).toBe(VALID);
  });

  it('refuses to turn auth off unless explicitly allowed', async () => {
    const dir = await tempDir();
    const withAuth = VALID.replace(
      'spec: {}',
      'spec:\n  auth:\n    enabled: true\n    provider: jwt\n',
    );
    expect(validateWorkspaceConfigSource(withAuth)).toEqual({ ok: true });
    await fs.writeFile(path.join(dir, 'anvio.yaml'), withAuth);
    const { hash } = await readWorkspaceConfigSource(dir);

    await expect(writeWorkspaceConfigSource(dir, VALID, { expectedHash: hash })).rejects.toThrow(
      /spec\.auth\.enabled/,
    );
  });
});
