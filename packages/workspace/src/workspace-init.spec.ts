import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from './index.js';

const CONFIG_FILES = [
  'anvio.yaml',
  'providers/routing.yaml',
  'mcp/servers.yaml',
  'hooks/hooks.yaml',
  'harness/defaults.yaml',
  'harness/channel-profiles.yaml',
  'tools/gateway.yaml',
];

describe('Workspace.init', () => {
  let root: string;
  const read = (file: string) => fs.readFile(path.join(root, file), 'utf-8');
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-init-'));
  });
  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('writes every default config file into an empty directory', async () => {
    await Workspace.init(root);
    for (const file of CONFIG_FILES) expect(await read(file), file).not.toBe('');
  });

  it('keeps edited config files and restores only the missing ones', async () => {
    await Workspace.init(root);
    for (const file of CONFIG_FILES) await fs.appendFile(path.join(root, file), '\n# mine\n');
    await fs.rm(path.join(root, 'hooks/hooks.yaml'));

    await Workspace.init(root);

    for (const file of CONFIG_FILES.filter((f) => f !== 'hooks/hooks.yaml')) {
      expect(await read(file), file).toContain('# mine');
    }
    expect(await read('hooks/hooks.yaml')).not.toContain('# mine');
  });
});
