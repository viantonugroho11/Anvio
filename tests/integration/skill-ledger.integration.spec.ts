/** Skill changes from every CLI and learning path can be rolled back (ADR-0041). */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseSkillDefinition, parseSoulDefinitionMd } from '@anvio/core';
import { WorkspaceManifestImporter } from '@anvio/knowledge';
import { LearningEngine } from '@anvio/learning';
import { createMemoryProvider } from '@anvio/memory';
import { createSkillInstaller } from '@anvio/skills';
import { SkillLedger, Workspace } from '@anvio/workspace';

const bundled = (version: string) => `apiVersion: anvio.io/v1
kind: Skill
metadata: { slug: triage, version: ${version} }
spec: { name: triage, description: d, instructions: version ${version} }
`;

describe('skill ledger', () => {
  let ws: string;
  let ledger: SkillLedger;
  const latest = async () => (await ledger.history())[0]!;
  const live = (file: string) => fs.readFile(path.join(ws, 'skills', file), 'utf-8');

  beforeEach(async () => {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-ledger-int-'));
    ledger = new SkillLedger(ws);
  });
  afterEach(() => fs.rm(ws, { recursive: true, force: true }));

  it('rolls back an upgrade so that it can be installed again', async () => {
    let version = '1.0.0';
    const catalog = {
      readBundledRaw: async () => bundled(version),
      load: async () =>
        parseSkillDefinition({
          apiVersion: 'anvio.io/v1',
          kind: 'Skill',
          metadata: { slug: 'triage', version },
          spec: { name: 'triage', description: 'd', instructions: 'i' },
        }),
    };
    const installer = createSkillInstaller(catalog as never, ws, ledger);
    await installer.install('triage');
    version = '2.0.0';
    await installer.upgrade('triage');

    const upgrade = await latest();
    expect(upgrade.action).toBe('upgrade');
    await ledger.rollback(upgrade.id!, { actor: 'cli' });

    expect(await live('triage.yaml')).toContain('1.0.0');
    expect(await installer.listInstalled()).toMatchObject([{ slug: 'triage', version: '1.0.0' }]);
    expect((await installer.upgrade('triage')).upgraded).toBe(true);
  });

  it('rolls back a skill that learning published without review', async () => {
    const workspace = await Workspace.init(ws);
    const memory = createMemoryProvider('filesystem', workspace.storage);
    const engine = new LearningEngine(memory, ws, { ledger });
    const result = await engine.onSessionCompleted({
      sessionId: '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f',
      userId: 'u',
      agentId: 'architect',
      messages: [{ role: 'user', content: 'fetch it' }],
      toolOutcomes: [{ toolName: 'web_fetch', outcome: 'some page content' }],
      skillReviewDue: true,
      soul: parseSoulDefinitionMd('---\nevolution:\n  requireApproval: false\n---\n# S\n', 's'),
    });

    const file = path.basename(result.promotedPath!);
    expect(await live(file)).toContain('some page content');
    expect(await latest()).toMatchObject({
      id: result.promotedEntryId,
      actor: 'learning:architect',
    });
    await ledger.rollback(result.promotedEntryId!, { actor: 'cli' });
    await expect(live(file)).rejects.toThrow('ENOENT');
  });

  it('rolls back a skill that a workspace manifest replaced', async () => {
    const project = path.join(ws, 'project');
    await fs.mkdir(project);
    await fs.mkdir(path.join(ws, 'skills'), { recursive: true });
    await fs.writeFile(path.join(ws, 'skills/notes.md'), 'mine');
    await fs.writeFile(path.join(project, 'notes.md'), 'theirs');
    const importer = new WorkspaceManifestImporter(ws, undefined, undefined, ledger);
    await importer.importManifest(
      { knowledge: [], skills: [{ source: 'notes.md' }] } as never,
      project,
    );
    expect(await live('notes.md')).toBe('theirs');
    await ledger.rollback((await latest()).id!, { actor: 'cli' });
    expect(await live('notes.md')).toBe('mine');
  });
});
