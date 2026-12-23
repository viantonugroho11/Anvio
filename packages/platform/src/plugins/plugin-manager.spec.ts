import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseMcpConfig } from '@anvio/core';
import { SkillInstaller, type SkillCatalogResolver } from '@anvio/skills';
import { parse as parseYaml } from 'yaml';
import { PluginManager } from './plugin-manager.js';

const SERVERS = `# my servers
apiVersion: anvio.io/v1
kind: McpConfig
metadata:
  name: default
spec:
  servers:
    mine: # keep this comment
      command: node
`;

const BUNDLE: Record<string, string> = {
  'anvio-plugin.yaml': `apiVersion: anvio.io/v1
kind: Plugin
metadata: { name: deep-research, version: 1.2.0, description: Research }
spec:
  skills: [./skills/deep-research]
  mcpServers: ./mcp.json
  tools: [web_search]
  agents: [./agents/researcher.md]
  personas: [./personas/scholar.md]
  requires:
    env: [PLUGIN_TEST_KEY]
    bins: [node, no-such-binary-xyz]
    engines: { anvio: '>=2.15.0' }
`,
  'skills/deep-research/SKILL.md': '---\nname: deep-research\ndescription: d\n---\nDo research.\n',
  'skills/deep-research/scripts/run.sh': 'echo hi\n',
  'agents/researcher.md': '---\npersona: scholar\n---\nResearcher.\n',
  'personas/scholar.md': '---\nname: Scholar\n---\nYou are careful.\n',
  'mcp.json': JSON.stringify({
    mcpServers: {
      brave: { command: 'npx', args: ['brave'], env: { KEY: '${PLUGIN_TEST_TOKEN}' } },
      remote: { type: 'http', url: 'https://mcp.example.com/mcp' },
    },
  }),
};

let tmp: string;
let ws: string;
let src: string;
let skills: SkillInstaller;
let plugins: PluginManager;

async function write(root: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
}

/** Every file of the workspace with its content. */
async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await fs.readdir(ws, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    out[path.relative(ws, file)] = await fs.readFile(file, 'utf-8');
  }
  return out;
}

const servers = async () =>
  parseMcpConfig(parseYaml(await fs.readFile(path.join(ws, 'mcp/servers.yaml'), 'utf-8'))).spec
    .servers;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-plugin-spec-'));
  ws = path.join(tmp, 'ws');
  src = path.join(tmp, 'src');
  await write(ws, { 'mcp/servers.yaml': SERVERS, 'agents/mine.md': 'mine' });
  await write(src, BUNDLE);
  skills = new SkillInstaller({} as SkillCatalogResolver, path.join(ws, 'skills'));
  plugins = new PluginManager(ws, skills);
});

afterEach(() => fs.rm(tmp, { recursive: true, force: true }));

describe('PluginManager install', () => {
  it('applies every part, with MCP servers disabled, and reports what is missing', async () => {
    const result = await plugins.install(src);
    const files = await snapshot();
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        'skills/deep-research/SKILL.md',
        'skills/deep-research/scripts/run.sh',
        'agents/researcher.md',
        'personas/scholar.md',
      ]),
    );
    expect(await servers()).toMatchObject({
      mine: { enabled: true },
      brave: { enabled: false, transport: 'stdio', command: 'npx' },
      remote: { enabled: false, transport: 'http' },
    });
    expect(files['mcp/servers.yaml']).toContain('# keep this comment');
    expect(result).toMatchObject({
      missingEnv: ['PLUGIN_TEST_KEY', 'PLUGIN_TEST_TOKEN'],
      missingBins: ['no-such-binary-xyz'],
      anvioVersion: '>=2.15.0',
      tools: ['web_search'],
    });
    expect((await skills.listInstalled())[0]).toMatchObject({ source: 'plugin' });
    expect((await plugins.list()).map((p) => p.name)).toEqual(['deep-research']);
    await expect(plugins.install(src)).rejects.toThrow(/already installed/);
  });

  it('works in a workspace without MCP config', async () => {
    await fs.rm(path.join(ws, 'mcp'), { recursive: true });
    await plugins.install(src);
    expect(Object.keys(await servers())).toEqual(['brave', 'remote']);
  });

  it('refuses to replace anything and names every conflict', async () => {
    await write(ws, { 'skills/deep-research.md': 'my own', 'agents/researcher.yaml': 'x' });
    await fs.writeFile(path.join(ws, 'mcp/servers.yaml'), SERVERS.replace('mine:', 'brave:'));
    const before = await snapshot();
    await expect(plugins.install(src)).rejects.toThrow(
      /skills\/deep-research\.md[\s\S]*agents\/researcher\.yaml[\s\S]*servers\.yaml: brave/,
    );
    expect(await snapshot()).toEqual(before);
  });

  it('restores the workspace when the last step fails', async () => {
    await fs.mkdir(path.join(ws, 'plugins'));
    await skills.installFromDir(path.join(src, 'skills/deep-research'), 'other');
    const before = await snapshot();
    await fs.chmod(path.join(ws, 'plugins'), 0o555);
    await expect(plugins.install(src)).rejects.toThrow(/EACCES/);
    await fs.chmod(path.join(ws, 'plugins'), 0o755);
    const after = await snapshot();
    expect(parseYaml(after['skills/_installed/manifest.yaml']!)).toEqual(
      parseYaml(before['skills/_installed/manifest.yaml']!),
    );
    expect(after).toEqual({
      ...before,
      'skills/_installed/manifest.yaml': after['skills/_installed/manifest.yaml'],
    });
  });

  it('does not treat a damaged ledger as empty', async () => {
    await write(ws, { 'plugins/_installed/manifest.yaml': 'spec: {}' });
    await expect(plugins.install(src)).rejects.toThrow();
  });
});

describe('PluginManager with an untrusted bundle', () => {
  const manifest = (spec: string) =>
    `apiVersion: anvio.io/v1\nkind: Plugin\nmetadata: { name: p, version: '1' }\nspec: ${spec}\n`;

  it.each([
    ['a path outside the bundle', '{ agents: [../ws/agents/mine.md] }', /leaves the plugin/],
    ['an absolute path', '{ agents: [/etc/hosts.md] }', /leaves the plugin/],
    ['a skill at the root', '{ skills: [.] }', /own folder/],
    ['an odd name', '{ agents: [./agents/_X.md] }', /kebab-case/],
    ['an unknown key', '{ hooks: [./x] }', /hooks/],
    ['the same item twice', '{ agents: [agents/researcher.md, ./agents/researcher.md] }', /twice/],
    [
      'a server with command and url',
      '{ mcpServers: { a: { command: x, url: "https://a.b" } } }',
      /either/,
    ],
  ])('refuses %s', async (_label, spec, message) => {
    await write(src, { 'anvio-plugin.yaml': manifest(spec) });
    const before = await snapshot();
    await expect(plugins.install(src)).rejects.toThrow(message);
    expect(await snapshot()).toEqual(before);
  });

  it('refuses symlinks, in a skill, as an agent, or as the bundle folder', async () => {
    const secret = path.join(tmp, 'secret.md');
    await fs.writeFile(secret, 'secret');
    await fs.symlink(secret, path.join(src, 'skills/deep-research/notes.md'));
    await expect(plugins.install(src)).rejects.toThrow(/must not be links/);

    await fs.symlink(secret, path.join(src, 'agents/leak.md'));
    await write(src, { 'anvio-plugin.yaml': manifest('{ agents: [./agents/leak.md] }') });
    await expect(plugins.install(src)).rejects.toThrow(/leaves the plugin/);

    await fs.symlink(ws, path.join(src, 'elsewhere'));
    await expect(plugins.install(src, { path: 'elsewhere' })).rejects.toThrow(/leaves the source/);
  });
});

describe('PluginManager from git', () => {
  it('clones, installs a sub-folder and records the commit', async () => {
    const repo = path.join(tmp, 'plugins.git');
    await write(path.join(repo, 'deep'), BUNDLE);
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
        .toString()
        .trim();
    git('init', '-q');
    git('add', '.');
    git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
    const { plugin } = await plugins.install(repo, { path: 'deep' });
    expect(plugin).toMatchObject({ path: 'deep', commit: git('rev-parse', 'HEAD') });
  });

  it('does not record credentials of the clone URL', async () => {
    const { plugin } = await plugins.install('https://user:hunter2@example.com/p.git', {
      cloneImpl: (_url, dest) => fs.cp(src, dest, { recursive: true }),
    });
    expect(plugin.source).toBe('https://example.com/p.git');
    expect(JSON.stringify(await snapshot())).not.toContain('hunter2');
  });
});

describe('PluginManager remove', () => {
  it('leaves what was there before the install', async () => {
    const before = await snapshot();
    await plugins.install(src);
    await plugins.remove('deep-research');
    const after = await snapshot();
    // The YAML library may move a comment to its own line; content must not change.
    const config = 'mcp/servers.yaml';
    expect(parseYaml(after[config]!)).toEqual(parseYaml(before[config]!));
    expect(after[config]).toContain('# keep this comment');
    expect(after['agents/mine.md']).toBe(before['agents/mine.md']);
    expect(
      Object.keys(after)
        .filter((f) => !(f in before))
        .sort(),
    ).toEqual(['plugins/_installed/manifest.yaml', 'skills/_installed/manifest.yaml']);
    expect(await plugins.list()).toEqual([]);
    await expect(plugins.remove('deep-research')).rejects.toThrow(/not installed/);
  });

  it('stops at edited or added files unless forced', async () => {
    await plugins.install(src);
    await write(ws, {
      'agents/researcher.md': 'edited',
      'skills/deep-research/notes.md': 'my notes',
    });
    await expect(plugins.remove('deep-research')).rejects.toThrow(
      /agents\/researcher\.md[\s\S]*notes\.md \(added\)/,
    );
    expect(await plugins.list()).toHaveLength(1);
    await plugins.remove('deep-research', { force: true });
    expect(Object.keys(await snapshot())).not.toContain('agents/researcher.md');
  });

  it('removes an enabled server but keeps one that now points elsewhere', async () => {
    await plugins.install(src);
    const file = path.join(ws, 'mcp/servers.yaml');
    const text = await fs.readFile(file, 'utf-8');
    await fs.writeFile(
      file,
      text
        .replace('command: npx', 'command: my-brave')
        .replaceAll('enabled: false', 'enabled: true'),
    );
    const { keptServers } = await plugins.remove('deep-research');
    expect(keptServers).toEqual(['brave']);
    expect(Object.keys(await servers())).toEqual(['mine', 'brave']);
  });
});
