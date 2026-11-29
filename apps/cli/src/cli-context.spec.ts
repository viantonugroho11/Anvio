import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultWorkspacePath,
  ensureDefaultWorkspace,
  resolveWorkspacePath,
  writeStarterAgent,
} from './cli-context.js';

let tmp: string;
const env = { ...process.env };

beforeEach(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'anvio-cli-'));
  delete process.env.ANVIO_WORKSPACE;
  process.env.ANVIO_HOME = path.join(tmp, 'home');
});

afterEach(async () => {
  process.env = { ...env };
  vi.restoreAllMocks();
  await rm(tmp, { recursive: true, force: true });
});

describe('resolveWorkspacePath', () => {
  it('prefers ANVIO_WORKSPACE', () => {
    process.env.ANVIO_WORKSPACE = '/explicit';
    expect(resolveWorkspacePath()).toBe('/explicit');
  });

  it('uses ./workspace when it is a workspace', async () => {
    await mkdir(path.join(tmp, 'workspace'), { recursive: true });
    await writeFile(path.join(tmp, 'workspace', 'anvio.yaml'), 'kind: Workspace\n');
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
    expect(resolveWorkspacePath()).toBe(path.join(tmp, 'workspace'));
  });

  it('falls back to the global default anywhere else', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
    expect(resolveWorkspacePath()).toBe(path.join(tmp, 'home', 'workspace'));
    expect(defaultWorkspacePath()).toBe(path.join(tmp, 'home', 'workspace'));
  });
});

describe('starter workspace', () => {
  it('writes an assistant agent and persona into an empty workspace only', async () => {
    const root = path.join(tmp, 'ws');
    expect(await writeStarterAgent(root)).toBe(true);
    expect(await readFile(path.join(root, 'agents', 'assistant.md'), 'utf8')).toMatch(
      /persona: assistant/,
    );
    expect(existsSync(path.join(root, 'personas', 'assistant.md'))).toBe(true);
    expect(await writeStarterAgent(root)).toBe(false);
  });

  it('creates the default workspace on first run, and nothing elsewhere', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const other = path.join(tmp, 'elsewhere');
    await ensureDefaultWorkspace(other);
    expect(existsSync(other)).toBe(false);

    const def = defaultWorkspacePath();
    await ensureDefaultWorkspace(def);
    expect(existsSync(path.join(def, 'anvio.yaml'))).toBe(true);
    expect(existsSync(path.join(def, 'agents', 'assistant.md'))).toBe(true);
  });
});
