import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cmdInit } from './sessions.js';

describe('anvio init', () => {
  let tmp: string;
  let output: string[];
  const created = (dir: string) => existsSync(path.join(tmp, dir, 'anvio.yaml'));

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-cli-init-'));
    output = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void output.push(line));
    vi.stubEnv('ANVIO_HOME', path.join(tmp, 'home'));
    vi.stubEnv('ANVIO_WORKSPACE', path.join(tmp, 'env'));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('uses ANVIO_WORKSPACE, as every other command does', async () => {
    await cmdInit();
    expect(created('env')).toBe(true);
    expect(created('home/workspace')).toBe(false);
    expect(output.join('\n')).not.toContain('export ANVIO_WORKSPACE');
  });

  it('prefers a path argument, and says how to use it', async () => {
    await cmdInit(path.join(tmp, 'arg'));
    expect(created('arg')).toBe(true);
    expect(created('env')).toBe(false);
    expect(output).toContain(`Use it with: export ANVIO_WORKSPACE=${path.join(tmp, 'arg')}`);
  });

  it('uses the global default without either', async () => {
    vi.stubEnv('ANVIO_WORKSPACE', undefined);
    await cmdInit();
    expect(created('home/workspace')).toBe(true);
  });

  it('says that an existing workspace was kept', async () => {
    await cmdInit();
    expect(output[0]).toMatch(/^Workspace initialized at/);
    output.length = 0;
    await cmdInit();
    expect(output[0]).toMatch(/^Workspace already exists at .*Existing files were kept/);
  });
});
