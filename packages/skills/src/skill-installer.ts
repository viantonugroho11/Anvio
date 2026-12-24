import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  parseSkillMd,
  type SkillChange,
  type SkillDefinition,
  type SkillLedgerPort,
} from '@anvio/core';
import type { SkillCatalogResolver } from './catalog-resolver.js';

export type SkillInstallSource = 'bundled' | 'url' | 'dir' | 'plugin';

export interface InstalledSkillManifest {
  apiVersion: 'anvio.io/v1';
  kind: 'SkillManifest';
  spec: {
    installed: Array<{ slug: string; version: string; source: SkillInstallSource; installedAt: string }>;
  };
}

export class SkillInstaller {
  constructor(
    private readonly catalog: SkillCatalogResolver,
    private readonly workspaceSkillsDir: string,
    private readonly ledger?: SkillLedgerPort,
  ) {}

  /** Log a change so it can be rolled back. Installs are only run from the CLI. */
  private async logged(
    slug: string,
    action: SkillChange['action'],
    reason: string | undefined,
    apply: () => Promise<void>,
  ): Promise<void> {
    if (this.ledger) await this.ledger.record({ slug, action, actor: 'cli', reason }, apply);
    else await apply();
  }

  private async writeBundled(slug: string, raw: string, skill: SkillDefinition): Promise<void> {
    await fs.mkdir(this.workspaceSkillsDir, { recursive: true });
    await fs.writeFile(path.join(this.workspaceSkillsDir, `${slug}.yaml`), raw, 'utf-8');
    await this.recordInstall(skill, 'bundled');
  }

  private manifestPath(): string {
    return path.join(this.workspaceSkillsDir, '_installed/manifest.yaml');
  }

  async install(slug: string): Promise<SkillDefinition> {
    const raw = await this.catalog.readBundledRaw(slug);
    if (!raw) {
      throw new Error(`Skill ${slug} is not available in bundled catalog`);
    }

    const skill = (await this.catalog.load(slug));
    await this.logged(slug, 'install', 'bundled', () => this.writeBundled(slug, raw, skill));
    return skill;
  }

  /**
   * Install an agentskills.io / Hermes-style skill folder (`<dir>/SKILL.md` plus
   * optional `scripts/`, `references/`, …) into `skills/<slug>/`.
   */
  async installFromDir(
    srcDir: string,
    slug = path.basename(path.resolve(srcDir)),
    source: SkillInstallSource = 'dir',
  ): Promise<SkillDefinition> {
    const raw = await fs.readFile(path.join(srcDir, 'SKILL.md'), 'utf-8').catch(() => null);
    if (!raw) {
      throw new Error(`No SKILL.md found in ${srcDir}`);
    }
    const skill = parseSkillMd(raw, slug, { baseDir: `skills/${slug}` });

    const dest = path.join(this.workspaceSkillsDir, slug);
    await this.logged(slug, 'install', source, async () => {
      await fs.rm(dest, { recursive: true, force: true });
      await fs.cp(srcDir, dest, { recursive: true });
      await this.recordInstall(skill, source);
    });
    return skill;
  }

  async upgrade(slug: string): Promise<{ skill: SkillDefinition; upgraded: boolean; previousVersion: string | null }> {
    const manifest = await this.readManifest();
    const existing = manifest.spec.installed.find((s) => s.slug === slug);

    const raw = await this.catalog.readBundledRaw(slug);
    if (!raw) {
      throw new Error(`Skill ${slug} is not available in bundled catalog`);
    }
    const latestSkill = await this.catalog.load(slug);

    if (existing && existing.version === latestSkill.metadata.version) {
      return { skill: latestSkill, upgraded: false, previousVersion: existing.version };
    }

    await this.logged(slug, 'upgrade', 'bundled', () => this.writeBundled(slug, raw, latestSkill));

    return { skill: latestSkill, upgraded: true, previousVersion: existing?.version ?? null };
  }

  async listInstalled(): Promise<InstalledSkillManifest['spec']['installed']> {
    const manifest = await this.readManifest();
    return manifest.spec.installed;
  }

  async remove(slug: string): Promise<void> {
    await this.logged(slug, 'rm', undefined, async () => {
      await fs.rm(path.join(this.workspaceSkillsDir, `${slug}.yaml`), { force: true });
      await fs.rm(path.join(this.workspaceSkillsDir, slug), { recursive: true, force: true });
      const manifest = await this.readManifest();
      manifest.spec.installed = manifest.spec.installed.filter((s) => s.slug !== slug);
      await this.writeManifest(manifest);
    });
  }

  private async recordInstall(skill: SkillDefinition, source: SkillInstallSource): Promise<void> {
    const manifest = await this.readManifest();
    const entry = {
      slug: skill.metadata.slug,
      version: skill.metadata.version,
      source,
      installedAt: new Date().toISOString(),
    };
    const idx = manifest.spec.installed.findIndex((s) => s.slug === skill.metadata.slug);
    if (idx >= 0) manifest.spec.installed[idx] = entry;
    else manifest.spec.installed.push(entry);
    await this.writeManifest(manifest);
  }

  private async readManifest(): Promise<InstalledSkillManifest> {
    try {
      const raw = await fs.readFile(this.manifestPath(), 'utf-8');
      return parseYaml(raw) as InstalledSkillManifest;
    } catch {
      return { apiVersion: 'anvio.io/v1', kind: 'SkillManifest', spec: { installed: [] } };
    }
  }

  private async writeManifest(manifest: InstalledSkillManifest): Promise<void> {
    await fs.mkdir(path.dirname(this.manifestPath()), { recursive: true });
    await fs.writeFile(this.manifestPath(), stringifyYaml(manifest), 'utf-8');
  }
}

export function createSkillInstaller(
  catalog: SkillCatalogResolver,
  workspacePath: string,
  ledger?: SkillLedgerPort,
): SkillInstaller {
  return new SkillInstaller(catalog, path.join(workspacePath, 'skills'), ledger);
}
