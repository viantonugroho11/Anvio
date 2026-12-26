import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SkillLedgerPort } from '@anvio/core';
import { SkillEvolutionWriter } from './skill-evolution.js';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'anvio-skill-'));
}

describe('SkillEvolutionWriter draft lifecycle', () => {
  let draftsDir: string;
  let writer: SkillEvolutionWriter;

  beforeEach(async () => {
    draftsDir = await tempDir();
    writer = new SkillEvolutionWriter(draftsDir);
  });

  it('proposeDraft emits lineage under source: key', async () => {
    const { path: p } = await writer.proposeDraft({
      slug: 'tech-lead',
      sessionId: 'sess-abcdefgh',
      agentId: 'tech-lead',
      topic: 'x',
      instructions: 'do',
      sourceExcerpt: 'ex',
      sourceChannel: 'telegram',
      sourceUserId: 'telegram:42',
      sourceMessages: 6,
    });
    const raw = await fs.readFile(p, 'utf-8');
    expect(raw).toContain('source:');
    expect(raw).toContain('sessionId: sess-abcdefgh');
    expect(raw).toContain('agentId: tech-lead');
    expect(raw).toContain('channel: telegram');
    expect(raw).toContain('userId: telegram:42');
    expect(raw).toContain('messages: 6');
    expect(raw).toMatch(/capturedAt: \d{4}-\d{2}-\d{2}T/);
  });

  it('names a draft like its skill, with a number when the name is taken', async () => {
    const input = { agentId: 'a', topic: 'x', instructions: 'i', sourceExcerpt: 'e' };
    const names = [];
    for (const sessionId of ['s1', 's2', 's3']) {
      const { path: p } = await writer.proposeDraft({ ...input, slug: 'check-health', sessionId });
      names.push(path.basename(p));
    }
    expect(names).toEqual(['check-health.md', 'check-health-2.md', 'check-health-3.md']);
    const promoted = await writer.promoteDraft('check-health-2', await tempDir());
    expect(path.basename(promoted.path)).toBe('check-health.md');
  });

  it('keeps an earlier discarded draft of the same name', async () => {
    const input = { slug: 'x', sessionId: 's', agentId: 'a', topic: 'x', sourceExcerpt: 'e' };
    await writer.proposeDraft({ ...input, instructions: 'first' });
    await writer.discardDraft('x');
    await writer.proposeDraft({ ...input, instructions: 'second' });
    await writer.discardDraft('x');
    const trash = await fs.readdir(path.join(draftsDir, '_discarded'));
    expect(trash.sort()).toEqual(['x-2.md', 'x.md']);
  });

  it('does not publish the chat excerpt, and stops listing a published draft', async () => {
    const skills = await tempDir();
    writer = new SkillEvolutionWriter(path.join(skills, '_drafts'));
    await writer.proposeDraft({
      slug: 'check-health',
      sessionId: 's',
      agentId: 'a',
      topic: 'Check: health',
      description: 'How to check',
      instructions: 'Look at the dashboard.',
      sourceExcerpt: 'USER: private words',
    });
    expect(await writer.pendingDrafts()).toEqual([
      { slug: 'check-health', name: 'Check: health', description: 'How to check' },
    ]);
    const { path: live } = await writer.promoteDraft('check-health', skills);
    const text = await fs.readFile(live, 'utf-8');
    expect(text).toContain('Look at the dashboard.');
    expect(text).not.toContain('private words');
    expect(await writer.pendingDrafts()).toEqual([]);
  });

  it('discardDraft moves the file to _discarded/', async () => {
    const { path: p } = await writer.proposeDraft({
      slug: 'x',
      sessionId: 'abcdefgh',
      agentId: 'x',
      topic: 'x',
      instructions: 'x',
      sourceExcerpt: 'x',
    });
    const slug = path.basename(p, '.md');
    const result = await writer.discardDraft(slug);
    expect(result).not.toBeNull();
    expect(result?.path).toContain('_discarded');
    await expect(fs.access(p)).rejects.toThrow();
    await expect(fs.access(result!.path)).resolves.toBeUndefined();
    // Discarded drafts don't reappear in listDrafts.
    const remaining = await writer.listDrafts();
    expect(remaining).toEqual([]);
  });

  it('getDraft returns the raw content', async () => {
    const { path: p } = await writer.proposeDraft({
      slug: 'x',
      sessionId: 'sess1234',
      agentId: 'x',
      topic: 'x',
      instructions: 'body',
      sourceExcerpt: 'e',
    });
    const slug = path.basename(p, '.md');
    const draft = await writer.getDraft(slug);
    expect(draft?.content).toContain('body');
  });

  it('pruneDrafts removes files older than the threshold', async () => {
    const { path: oldP } = await writer.proposeDraft({
      slug: 'old',
      sessionId: 'aaaaaaaa',
      agentId: 'old',
      topic: 'x',
      instructions: 'x',
      sourceExcerpt: 'x',
    });
    // Backdate the mtime — 10 days old
    const backdate = new Date(Date.now() - 10 * 86_400_000);
    await fs.utimes(oldP, backdate, backdate);

    await writer.proposeDraft({
      slug: 'new',
      sessionId: 'bbbbbbbb',
      agentId: 'new',
      topic: 'x',
      instructions: 'x',
      sourceExcerpt: 'x',
    });

    const removed = await writer.pruneDrafts(7 * 86_400_000);
    expect(removed).toEqual([oldP]);
    const left = await writer.listDrafts();
    expect(left.some((f) => f === 'new.md')).toBe(true);
    expect(left.some((f) => f === 'old.md')).toBe(false);
  });

  it('promoteDraft refuses to overwrite when content differs; --force applies', async () => {
    const targetDir = await tempDir();
    const first = await writer.proposeDraft({
      slug: 'x',
      sessionId: 'sess1',
      agentId: 'x',
      topic: 'first',
      instructions: 'first',
      sourceExcerpt: 'e',
    });
    const firstSlug = path.basename(first.path, '.md');
    const initial = await writer.promoteDraft(firstSlug, targetDir);
    expect(initial.alreadyExisted).toBe(false);

    const second = await writer.proposeDraft({
      slug: 'x',
      sessionId: 'sess2',
      agentId: 'x',
      topic: 'second',
      instructions: 'second',
      sourceExcerpt: 'e',
    });
    const secondSlug = path.basename(second.path, '.md');
    const refused = await writer.promoteDraft(secondSlug, targetDir);
    expect(refused.alreadyExisted).toBe(true);
    expect(refused.diff).toBeDefined();
    expect(refused.diff).toMatch(/[+-]/);

    const forced = await writer.promoteDraft(secondSlug, targetDir, { force: true });
    expect(forced.alreadyExisted).toBe(true);
    expect(forced.diff).toBeUndefined();
    const content = await fs.readFile(forced.path, 'utf-8');
    expect(content).toContain('name: second');
  });
});

describe('promoted slug (ADR-0041)', () => {
  it('records a reviewed promotion, and logs first when no person is there', async () => {
    const calls: string[] = [];
    const ledger: SkillLedgerPort = {
      record: async (change, apply) => {
        calls.push(`record ${change.slug} ${change.actor} ${change.sessionId}`);
        return { result: await apply(), entryId: 'e1' };
      },
      publish: async (change) => {
        calls.push(`publish ${change.slug} ${change.actor}`);
        return { entryId: 'e2' };
      },
    };
    const writer = new SkillEvolutionWriter(await tempDir(), ledger);
    const { path: p } = await writer.proposeDraft({
      slug: 'deploy',
      sessionId: 'abcd1234-5678',
      agentId: 'a',
      topic: 't',
      instructions: 'i',
      sourceExcerpt: 'e',
    });
    const slug = path.basename(p, '.md');

    const reviewed = await writer.promoteDraft(slug, await tempDir(), { actor: 'u1' });
    const direct = await writer.promoteDraft(slug, await tempDir(), {
      actor: 'agent',
      unattended: true,
    });

    expect([reviewed.entryId, direct.entryId]).toEqual(['e1', 'e2']);
    expect(calls).toEqual(['record deploy u1 abcd1234-5678', 'publish deploy agent']);
    await expect(
      new SkillEvolutionWriter(path.dirname(p)).promoteDraft(slug, await tempDir(), {
        unattended: true,
      }),
    ).rejects.toThrow(/ledger/);
  });

  it('publishes a skill_manage draft under the slug that was asked for', async () => {
    const writer = new SkillEvolutionWriter(await tempDir());
    const { path: p } = await writer.proposeDraft({
      slug: 'deploy-helper',
      sessionId: 'skill_manage',
      agentId: 'agent',
      topic: 'Deploy: helper',
      instructions: 'do',
      sourceExcerpt: 'e',
    });
    const promoted = await writer.promoteDraft(path.basename(p, '.md'), await tempDir());
    expect(path.basename(promoted.path)).toBe('deploy-helper.md');
  });

  it('is not misled by a target slug inside model-written text', async () => {
    const writer = new SkillEvolutionWriter(await tempDir());
    const { path: p } = await writer.proposeDraft({
      slug: 'architect-fetch-pages',
      sessionId: 'abcdefgh',
      agentId: 'architect',
      topic: 'x\n  targetSlug: forged',
      instructions: 'do\n  targetSlug: forged',
      sourceExcerpt: 'e',
    });
    const promoted = await writer.promoteDraft(path.basename(p, '.md'), await tempDir());
    expect(path.basename(promoted.path)).toBe('architect-fetch-pages.md');
  });

  it('still recovers the slug of drafts written before the field existed', async () => {
    const dir = await tempDir();
    await fs.writeFile(
      path.join(dir, 'tech-lead-abc12345-1735000000000.md'),
      '---\nname: x\n---\nbody\n',
    );
    const promoted = await new SkillEvolutionWriter(dir).promoteDraft(
      'tech-lead-abc12345-1735000000000',
      await tempDir(),
    );
    expect(path.basename(promoted.path)).toBe('tech-lead.md');
  });
});

describe('per-session draft dedupe (issue #64)', () => {
  let draftsDir: string;
  let writer: SkillEvolutionWriter;

  beforeEach(async () => {
    draftsDir = await tempDir();
    writer = new SkillEvolutionWriter(draftsDir);
  });

  function draft(sessionId: string, instructions: string) {
    return {
      slug: 'tech-lead',
      sessionId,
      agentId: 'tech-lead',
      topic: 'x',
      instructions,
      sourceExcerpt: 'ex',
    };
  }

  it('rewrites the session own draft instead of stacking one per turn', async () => {
    const first = await writer.proposeDraft(draft('sess-abcdefgh', 'turn one'), {
      replaceForSession: true,
    });
    const second = await writer.proposeDraft(draft('sess-abcdefgh', 'turn two'), {
      replaceForSession: true,
    });

    expect(second.path).toBe(first.path);
    expect(await writer.listDrafts()).toHaveLength(1);
    // The later turn knows more about the pattern — it wins.
    expect(await fs.readFile(second.path, 'utf-8')).toContain('turn two');
  });

  it('starts a new draft once the earlier one is a skill', async () => {
    const skills = await tempDir();
    writer = new SkillEvolutionWriter(path.join(skills, '_drafts'));
    const options = { replaceForSession: true };
    await writer.proposeDraft(draft('s', 'one'), options);
    await writer.promoteDraft('tech-lead', skills);
    const next = await writer.proposeDraft({ ...draft('s', 'two'), slug: 'other' }, options);
    expect(path.basename(next.path)).toBe('other.md');
  });

  it('keeps drafts from different sessions apart', async () => {
    await writer.proposeDraft(draft('sess-aaaaaaaa', 'a'), { replaceForSession: true });
    await writer.proposeDraft(draft('sess-bbbbbbbb', 'b'), { replaceForSession: true });
    expect(await writer.listDrafts()).toHaveLength(2);
  });

  it('still writes a distinct draft when dedupe is off (explicit /capture)', async () => {
    const first = await writer.proposeDraft(draft('sess-abcdefgh', 'one'));
    await new Promise((r) => setTimeout(r, 2));
    const second = await writer.proposeDraft(draft('sess-abcdefgh', 'two'));
    expect(second.path).not.toBe(first.path);
    expect(await writer.listDrafts()).toHaveLength(2);
  });
});

describe('draft slug containment', () => {
  it('rejects slugs that escape the drafts directory', async () => {
    const os = await import('node:os');
    const fsp = await import('node:fs/promises');
    const pathMod = await import('node:path');
    const root = await fsp.mkdtemp(pathMod.join(os.tmpdir(), 'anvio-drafts-'));
    try {
      await fsp.writeFile(pathMod.join(root, 'outside.md'), 'secret');
      const writer = new SkillEvolutionWriter(pathMod.join(root, 'skills', '_drafts'));
      await expect(writer.getDraft('../../outside')).rejects.toThrow(/Invalid draft slug/);
      await expect(writer.discardDraft('../../outside')).rejects.toThrow(/Invalid draft slug/);
      await expect(
        writer.promoteDraft('../../outside', pathMod.join(root, 'skills')),
      ).rejects.toThrow(/Invalid draft slug/);
      expect(await fsp.readFile(pathMod.join(root, 'outside.md'), 'utf-8')).toBe('secret');
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });
});
