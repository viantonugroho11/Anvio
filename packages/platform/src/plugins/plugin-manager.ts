import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  mcpServerSpecSchema,
  parseMcpConfig,
  pluginLedgerSchema,
  resolveInsideRoot,
  resolveRealInsideRoot,
  writeFileAtomic,
  type InstalledPlugin,
  type PluginMcpServer,
} from '@anvio/core';
import { cloneGitSource, isGitSource, type SkillInstaller } from '@anvio/skills';
import { parse as parseYaml, parseDocument, stringify as stringifyYaml } from 'yaml';
import { listFiles, readPluginBundle, type PluginBundle } from './bundle.js';

const run = promisify(execFile);

const LEDGER = 'plugins/_installed/manifest.yaml';
const MCP_CONFIG = 'mcp/servers.yaml';
const EMPTY_MCP_CONFIG = `apiVersion: anvio.io/v1
kind: McpConfig
metadata:
  name: default
spec:
  servers: {}
`;

export interface PluginInstallOptions {
  /** Folder of the plugin inside the source. */
  path?: string;
  /** Branch or tag, for git sources. */
  ref?: string;
  /** Injected for tests. */
  cloneImpl?: (url: string, dest: string, ref?: string) => Promise<void>;
}

export interface PluginInstallResult {
  plugin: InstalledPlugin;
  /** Things the user has to provide or decide; nothing here is done for them. */
  missingEnv: string[];
  missingBins: string[];
  anvioVersion?: string;
  tools: string[];
}

export interface PluginRemoveResult {
  plugin: InstalledPlugin;
  /** Servers left in place because they no longer are the ones the plugin added. */
  keptServers: string[];
}

/**
 * Installs plugin bundles (ADR-0040, phase 1). A plugin is only files merged into
 * the workspace: skills, agents, personas and MCP servers. An install either
 * applies completely or leaves the workspace as it was, never replaces something
 * that is already there, and adds MCP servers disabled.
 */
export class PluginManager {
  constructor(
    private readonly workspaceRoot: string,
    private readonly skills: SkillInstaller,
  ) {}

  async list(): Promise<InstalledPlugin[]> {
    const raw = await readOptional(this.at(LEDGER));
    // A damaged ledger must not read as "nothing installed": the next write would
    // then forget every plugin.
    return raw === undefined ? [] : pluginLedgerSchema.parse(parseYaml(raw)).spec.installed;
  }

  async get(name: string): Promise<InstalledPlugin> {
    const plugin = (await this.list()).find((p) => p.name === name);
    if (!plugin) throw new Error(`Plugin "${name}" is not installed`);
    return plugin;
  }

  async install(source: string, options: PluginInstallOptions = {}): Promise<PluginInstallResult> {
    const git = isGitSource(source);
    if (options.ref && !git) throw new Error('--ref only applies to git sources');
    const tmp = git ? await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-plugin-')) : undefined;
    try {
      let root = path.resolve(source);
      let commit: string | undefined;
      if (tmp) {
        root = path.join(tmp, 'repo');
        await (options.cloneImpl ?? cloneGitSource)(source, root, options.ref);
        commit = await headCommit(root);
      }
      if (options.path) {
        root = await resolveRealInsideRoot(root, options.path, '--path leaves the source');
      }
      const bundle = await readPluginBundle(root);
      return await this.apply(bundle, {
        source: git ? withoutCredentials(source) : path.resolve(source),
        path: options.path,
        ref: options.ref,
        commit,
      });
    } finally {
      if (tmp) await fs.rm(tmp, { recursive: true, force: true });
    }
  }

  /**
   * Remove what the plugin installed. Files changed or added since the install stop
   * the removal unless `force` is set.
   */
  async remove(name: string, options: { force?: boolean } = {}): Promise<PluginRemoveResult> {
    const plugin = await this.get(name);
    if (!options.force) {
      const changed = await this.changedFiles(plugin);
      if (changed.length > 0) {
        throw new Error(
          `Files of "${name}" changed since the install; removing would delete them:\n` +
            `${changed.map((f) => `  ${f}`).join('\n')}\nUse --force to remove anyway.`,
        );
      }
    }

    const keptServers = await this.removeServers(plugin.mcpServers);
    for (const slug of plugin.skills) await this.skills.remove(slug);
    for (const file of [
      ...plugin.agents.map((a) => `agents/${a}.md`),
      ...plugin.personas.map((p) => `personas/${p}.md`),
    ]) {
      await fs.rm(this.at(file), { force: true });
    }
    // Last, so an interrupted removal can be repeated.
    await this.writeLedger((await this.list()).filter((p) => p.name !== name));
    return { plugin, keptServers };
  }

  private async apply(
    bundle: PluginBundle,
    origin: Pick<InstalledPlugin, 'source' | 'path' | 'ref' | 'commit'>,
  ): Promise<PluginInstallResult> {
    const { metadata, spec } = bundle.manifest;
    const installed = await this.list();
    if (installed.some((p) => p.name === metadata.name)) {
      throw new Error(`Plugin "${metadata.name}" is already installed; remove it first`);
    }
    const mcpBefore = await readOptional(this.at(MCP_CONFIG));
    await this.assertNoConflicts(bundle, mcpBefore);

    // Each undo is registered before its step, so a step that fails halfway is
    // cleaned up as well. Nothing existed at these paths, so undo can delete.
    const undo: Array<() => Promise<void>> = [];
    try {
      const files: Record<string, string> = {};
      for (const skill of bundle.skills) {
        undo.push(() => this.skills.remove(skill.name));
        await this.skills.installFromDir(skill.source, skill.name, 'plugin');
        for (const file of await listFiles(skill.source)) {
          const target = path.posix.join('skills', skill.name, toPosix(file));
          files[target] = await hashFile(this.at(target));
        }
      }
      for (const [dir, items] of [
        ['agents', bundle.agents],
        ['personas', bundle.personas],
      ] as const) {
        for (const item of items) {
          const target = `${dir}/${item.name}.md`;
          undo.push(() => fs.rm(this.at(target), { force: true }));
          await fs.mkdir(this.at(dir), { recursive: true });
          await fs.copyFile(item.source, this.at(target));
          files[target] = await hashFile(this.at(target));
        }
      }
      if (Object.keys(bundle.mcpServers).length > 0) {
        undo.push(() =>
          mcpBefore === undefined
            ? fs.rm(this.at(MCP_CONFIG), { force: true })
            : writeFileAtomic(this.at(MCP_CONFIG), mcpBefore),
        );
        await writeFileAtomic(this.at(MCP_CONFIG), addServers(mcpBefore, bundle.mcpServers));
      }

      const plugin: InstalledPlugin = {
        name: metadata.name,
        version: metadata.version,
        ...(metadata.description ? { description: metadata.description } : {}),
        ecosystem: 'anvio',
        ...definedOnly(origin),
        installedAt: new Date().toISOString(),
        skills: bundle.skills.map((s) => s.name),
        agents: bundle.agents.map((a) => a.name),
        personas: bundle.personas.map((p) => p.name),
        files,
        mcpServers: Object.fromEntries(
          Object.entries(bundle.mcpServers).map(([id, s]) => [id, serverTarget(s)]),
        ),
      };
      await this.writeLedger([...installed, plugin]);

      const env = new Set([...spec.requires.env, ...referencedEnv(bundle.mcpServers)]);
      return {
        plugin,
        missingEnv: [...env].filter((name) => !process.env[name]),
        missingBins: await missingBins(spec.requires.bins),
        ...(spec.requires.engines.anvio ? { anvioVersion: spec.requires.engines.anvio } : {}),
        tools: spec.tools,
      };
    } catch (error) {
      const leftovers: unknown[] = [];
      for (const step of undo.reverse()) {
        await step().catch((undoError: unknown) => leftovers.push(undoError));
      }
      if (leftovers.length > 0) {
        throw new AggregateError(
          [error, ...leftovers],
          `Install of "${metadata.name}" failed (${messageOf(error)}) and could not be fully undone: ` +
            leftovers.map(messageOf).join('; '),
          { cause: error },
        );
      }
      throw error;
    }
  }

  private async assertNoConflicts(bundle: PluginBundle, mcpRaw: string | undefined): Promise<void> {
    const taken: string[] = [];
    for (const [dir, items] of [
      ['skills', bundle.skills],
      ['agents', bundle.agents],
      ['personas', bundle.personas],
    ] as const) {
      for (const { name } of items) {
        // The loader accepts all of these forms for one name.
        for (const form of [name, `${name}.md`, `${name}.yaml`, `${name}.yml`]) {
          if (await exists(this.at(`${dir}/${form}`))) taken.push(`${dir}/${form}`);
        }
      }
    }
    const servers = mcpRaw === undefined ? {} : parseMcpConfig(parseYaml(mcpRaw)).spec.servers;
    for (const id of Object.keys(bundle.mcpServers)) {
      if (Object.hasOwn(servers, id)) taken.push(`${MCP_CONFIG}: ${id}`);
    }
    if (taken.length > 0) {
      throw new Error(
        `Plugin "${bundle.manifest.metadata.name}" would replace existing items:\n` +
          taken.map((t) => `  ${t}`).join('\n'),
      );
    }
  }

  private async changedFiles(plugin: InstalledPlugin): Promise<string[]> {
    const changed: string[] = [];
    for (const [file, hash] of Object.entries(plugin.files)) {
      const target = this.at(file);
      if ((await exists(target)) && (await hashFile(target)) !== hash) changed.push(file);
    }
    for (const slug of plugin.skills) {
      const dir = this.at(`skills/${slug}`);
      if (!(await exists(dir))) continue;
      for (const file of await listFiles(dir)) {
        const relative = path.posix.join('skills', slug, toPosix(file));
        if (!Object.hasOwn(plugin.files, relative)) changed.push(`${relative} (added)`);
      }
    }
    return changed;
  }

  private async removeServers(servers: Record<string, string>): Promise<string[]> {
    const raw = await readOptional(this.at(MCP_CONFIG));
    if (raw === undefined || Object.keys(servers).length === 0) return [];
    const current = parseMcpConfig(parseYaml(raw)).spec.servers;
    const doc = parseDocument(raw);
    const kept: string[] = [];
    for (const [id, target] of Object.entries(servers)) {
      if (!Object.hasOwn(current, id)) continue;
      if (serverTarget(current[id]!) === target) doc.deleteIn(['spec', 'servers', id]);
      else kept.push(id);
    }
    await writeFileAtomic(this.at(MCP_CONFIG), doc.toString());
    return kept;
  }

  private async writeLedger(installed: InstalledPlugin[]): Promise<void> {
    const ledger = { apiVersion: 'anvio.io/v1', kind: 'PluginManifest', spec: { installed } };
    await writeFileAtomic(this.at(LEDGER), stringifyYaml(ledger));
  }

  private at(relative: string): string {
    return resolveInsideRoot(this.workspaceRoot, relative);
  }
}

/** Add servers, disabled, keeping the comments and formatting of the file. */
function addServers(raw: string | undefined, servers: Record<string, PluginMcpServer>): string {
  const doc = parseDocument(raw ?? EMPTY_MCP_CONFIG);
  for (const [id, server] of Object.entries(servers)) {
    const spec = { ...server, transport: server.url ? 'http' : 'stdio', enabled: false };
    mcpServerSpecSchema.parse(spec);
    doc.setIn(['spec', 'servers', id], doc.createNode(spec));
  }
  parseMcpConfig(doc.toJS());
  return doc.toString();
}

function serverTarget(server: { command?: string; url?: string }): string {
  return server.url ?? server.command ?? '';
}

function referencedEnv(servers: Record<string, PluginMcpServer>): string[] {
  const text = JSON.stringify(servers);
  // `${NAME:-default}` works without the variable, so it is not a requirement.
  return [...text.matchAll(/(?<!\$)\$\{([A-Za-z_][A-Za-z0-9_]*)(?::\?[^}]*)?\}/g)].map(
    (m) => m[1]!,
  );
}

async function missingBins(bins: string[]): Promise<string[]> {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const missing: string[] = [];
  for (const bin of bins) {
    const found = await Promise.all(dirs.map((dir) => exists(path.join(dir, bin))));
    if (!found.includes(true)) missing.push(bin);
  }
  return missing;
}

/** The ledger is a plain file people commit; a token in the clone URL must not land there. */
function withoutCredentials(source: string): string {
  if (!/^https?:\/\//.test(source)) return source;
  const url = new URL(source);
  url.username = '';
  url.password = '';
  return url.toString();
}

async function headCommit(repo: string): Promise<string | undefined> {
  try {
    return (await run('git', ['-C', repo, 'rev-parse', 'HEAD'])).stdout.trim();
  } catch {
    return undefined;
  }
}

function definedOnly<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

async function hashFile(file: string): Promise<string> {
  return createHash('sha256')
    .update(await fs.readFile(file))
    .digest('hex');
}

async function readOptional(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function exists(file: string): Promise<boolean> {
  return fs.lstat(file).then(
    () => true,
    () => false,
  );
}

function toPosix(file: string): string {
  return file.split(path.sep).join('/');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
