import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { SkillLedger } from './skill-ledger.js';
import { archiveSkill, listUnusedSkills, SkillUsage } from './skill-usage.js';

const DAY = 86_400_000;
const learned = (name: string) =>
  `---\nname: ${name}\nsource:\n  sessionId: s\n  capturedAt: 2026-01-01T00:00:00Z\n---\n\nDo it.\n`;
let root: string;
const file = (name: string) => path.join(root, 'skills', `${name}.md`);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-usage-'));
  await fs.mkdir(path.join(root, 'skills'), { recursive: true });
  await fs.mkdir(path.join(root, 'agents'), { recursive: true });
  for (const name of ['old', 'fresh', 'attached']) await fs.writeFile(file(name), learned(name));
  await fs.writeFile(file('hand'), '---\nname: hand\n---\nBy hand.\n');
  await fs.writeFile(path.join(root, 'agents', 'a.md'), '---\nskills: [attached]\n---\nhi\n');
});

describe('skill usage (ADR-0041)', () => {
  it('counts uses across restarts and knows what a session used', async () => {
    const usage = new SkillUsage(root);
    await Promise.all([usage.record('s1', ['old', 'fresh']), usage.record('s2', ['old'])]);
    expect(usage.inSession('s1')).toEqual(['old', 'fresh']);
    expect(usage.inSession('nope')).toEqual([]);
    const saved = await new SkillUsage(root).read();
    expect(saved!.skills.old).toMatchObject({ uses: 2 });
    expect(saved!.skills.fresh!.lastUsedAt).toBeDefined();
  });

  it('lists learned skills nobody used, never hand-written or attached ones', async () => {
    expect(await listUnusedSkills(root, { days: 30 })).toEqual({ since: undefined, skills: [] });

    const usage = new SkillUsage(root);
    await usage.record('s1', ['fresh']);
    const now = Date.now();
    // Not used yet, but only watched since today.
    expect((await listUnusedSkills(root, { days: 30, now })).skills).toEqual([]);

    const later = now + 31 * DAY;
    const data = (await usage.read())!;
    data.skills.fresh!.lastUsedAt = new Date(later - DAY).toISOString();
    await fs.writeFile(path.join(root, 'audit', 'skill-usage.json'), JSON.stringify(data));
    const unused = await listUnusedSkills(root, { days: 30, now: later });
    expect(unused.skills.map((s) => s.slug)).toEqual(['old']);
  });

  it('archives a learned skill, and rollback brings it back', async () => {
    const { entryId, path: archived } = await archiveSkill(root, 'old', { actor: 'cli' });
    await expect(fs.access(file('old'))).rejects.toThrow();
    expect(await fs.readFile(archived, 'utf-8')).toBe(learned('old'));
    expect(path.relative(root, archived)).toMatch(/^skills\/_archive\/old-/);

    await new SkillLedger(root).rollback(entryId!, { actor: 'cli' });
    expect(await fs.readFile(file('old'), 'utf-8')).toBe(learned('old'));
  });

  it('refuses hand-written, installed, missing and attached skills', async () => {
    const force = { actor: 'cli', force: true };
    await expect(archiveSkill(root, 'hand', force)).rejects.toThrow(/not learned/);
    await expect(archiveSkill(root, 'nope', force)).rejects.toThrow(/not found/i);
    await expect(archiveSkill(root, '../agents/a', force)).rejects.toThrow(/Invalid/);
    await fs.mkdir(path.join(root, 'skills/_installed'));
    await fs.writeFile(
      path.join(root, 'skills/_installed/manifest.yaml'),
      'spec:\n  installed:\n    - slug: fresh\n',
    );
    await expect(archiveSkill(root, 'fresh', force)).rejects.toThrow(/installed/);

    await expect(archiveSkill(root, 'attached', { actor: 'cli' })).rejects.toThrow(/agents\/a\.md/);
    await archiveSkill(root, 'attached', force);
    await expect(fs.access(file('attached'))).rejects.toThrow();
  });
});
