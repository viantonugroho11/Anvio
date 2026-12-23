import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseAgentMd,
  parsePersonaMd,
  parseSkillMd,
  pluginManifestSchema,
  pluginMcpFileSchema,
  pluginNameSchema,
  resolveRealInsideRoot,
  type PluginManifest,
  type PluginMcpServer,
} from '@anvio/core';
import { parse as parseYaml } from 'yaml';

export const PLUGIN_MANIFEST_FILE = 'anvio-plugin.yaml';

export interface BundleItem {
  name: string;
  /** Absolute path in the bundle: a folder for skills, a file otherwise. */
  source: string;
}

/** A plugin that has been read and checked, but not applied. */
export interface PluginBundle {
  manifest: PluginManifest;
  skills: BundleItem[];
  agents: BundleItem[];
  personas: BundleItem[];
  mcpServers: Record<string, PluginMcpServer>;
}

/**
 * Read and validate a bundle. Everything that can be wrong with the plugin itself
 * is reported here, before the workspace is touched. The bundle is untrusted: paths
 * may not leave it and symlinks are refused.
 */
export async function readPluginBundle(root: string): Promise<PluginBundle> {
  const file = path.join(root, PLUGIN_MANIFEST_FILE);
  const raw = await fs.readFile(file, 'utf-8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw new Error(`No ${PLUGIN_MANIFEST_FILE} found in ${root}`);
    throw error;
  });
  const manifest = check(PLUGIN_MANIFEST_FILE, () => pluginManifestSchema.parse(parseYaml(raw)));
  const { spec } = manifest;

  const skills: BundleItem[] = [];
  for (const entry of spec.skills) {
    const target = await insideBundle(root, entry);
    const dir = path.basename(target) === 'SKILL.md' ? path.dirname(target) : target;
    if (path.resolve(dir) === path.resolve(root)) {
      throw new Error(`Skill "${entry}" must be in its own folder, not the bundle root`);
    }
    const name = itemName('skill', path.basename(dir));
    await listFiles(dir);
    const text = await readText(path.join(dir, 'SKILL.md'), entry);
    check(entry, () => parseSkillMd(text, name));
    skills.push({ name, source: dir });
  }

  const agents = await readMarkdownItems(root, 'agent', spec.agents, parseAgentMd);
  const personas = await readMarkdownItems(root, 'persona', spec.personas, parsePersonaMd);
  for (const [kind, items] of Object.entries({ skill: skills, agent: agents, persona: personas })) {
    const names = items.map((i) => i.name);
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new Error(`The plugin lists ${kind} "${twice}" twice`);
  }

  let mcpServers: Record<string, PluginMcpServer> = {};
  if (typeof spec.mcpServers === 'string') {
    const entry = spec.mcpServers;
    const text = await readText(await insideBundle(root, entry), entry);
    mcpServers = check(entry, () => pluginMcpFileSchema.parse(JSON.parse(text)).mcpServers);
  } else if (spec.mcpServers) {
    mcpServers = spec.mcpServers;
  }

  return { manifest, skills, agents, personas, mcpServers };
}

async function readMarkdownItems(
  root: string,
  kind: string,
  entries: string[],
  parse: (source: string, slug: string) => unknown,
): Promise<BundleItem[]> {
  const items: BundleItem[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.md')) throw new Error(`Plugin ${kind} "${entry}" must be a .md file`);
    const source = await insideBundle(root, entry);
    const name = itemName(kind, path.basename(entry, '.md'));
    const text = await readText(source, entry);
    check(entry, () => parse(text, name));
    items.push({ name, source });
  }
  return items;
}

/** Files below `dir`, relative to it. Throws on anything but files and folders. */
export async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  const entries = await fs.readdir(path.join(dir, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(dir, relative)));
    else if (entry.isFile()) files.push(relative);
    else throw new Error(`Plugin files must not be links or special files: ${relative}`);
  }
  return files.sort();
}

function insideBundle(root: string, entry: string): Promise<string> {
  return resolveRealInsideRoot(root, entry, `Path leaves the plugin bundle: ${entry}`);
}

function itemName(kind: string, name: string): string {
  const parsed = pluginNameSchema.safeParse(name);
  if (!parsed.success) throw new Error(`Plugin ${kind} name "${name}" must be kebab-case`);
  return parsed.data;
}

async function readText(file: string, entry: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf-8');
  } catch (error) {
    throw new Error(`Cannot read "${entry}" listed by the plugin`, { cause: error });
  }
}

function check<T>(label: string, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} is invalid: ${reason}`, { cause: error });
  }
}
