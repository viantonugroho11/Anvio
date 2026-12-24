import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MemoryProvider, SkillLedgerPort } from '@anvio/core';
import { parseSkillMd, parseSoulDefinitionMd } from '@anvio/core';
import { LearningEngine } from './index.js';

const HAND = `---
name: Deploy
description: "How we deploy: the short version"
triggers:
  - deploy
---

# Deploy

1. Run the tests.
2. Push the tag.
`;
const LEARNED = HAND.replace(
  'triggers:',
  'source:\n  sessionId: s0\n  capturedAt: 2026-01-01T00:00:00Z\ntriggers:',
);
const memory = {
  store: async (e: unknown) => e,
  getByUser: async () => [],
} as unknown as MemoryProvider;
const patch = (find: string, replace: string, skill = 'deploy') =>
  JSON.stringify({ patch: { skill, edits: [{ find, replace }], reason: 'learned it' } });

let dir: string;
const skill = (name: string) => path.join(dir, 'skills', `${name}.md`);

function setup(replies: string[], ledger?: SkillLedgerPort) {
  const prompts: string[] = [];
  const modelProvider = {
    providerId: 'test',
    chat: async (request: { systemPrompt: string; messages: Array<{ content: string }> }) => {
      if (!request.systemPrompt.includes('agent skills')) return { content: '{"summary":"s"}' };
      prompts.push(`${request.systemPrompt}\n${request.messages[0]!.content}`);
      return { content: replies.shift() ?? '{"shouldCreate":false}' };
    },
  } as never;
  const engine = new LearningEngine(memory, dir, { modelProvider, ledger });
  const learn = (extra: object = {}) =>
    engine.onSessionCompleted({
      sessionId: 'abcdefgh-1',
      userId: 'u',
      agentId: 'ops',
      messages: [{ role: 'user', content: 'deploy it' }],
      skillReviewDue: true,
      activeSkills: ['deploy'],
      ...extra,
    });
  return { engine, prompts, learn };
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-patch-'));
  await fs.mkdir(path.join(dir, 'skills'), { recursive: true });
  await fs.writeFile(skill('deploy'), HAND);
  await fs.writeFile(
    skill('other'),
    '---\nname: Other\ndescription: Something else\n---\nOther text.\n',
  );
});

describe('patch drafts (ADR-0041)', () => {
  it('shows active skills in full, the rest by name, and drafts a change', async () => {
    const { engine, prompts, learn } = setup([
      patch('Push the tag.', 'Push the tag, then watch it.'),
    ]);
    const result = await learn();

    expect(prompts[0]).toContain('2. Push the tag.');
    expect(prompts[0]).toContain('other: Something else');
    expect(prompts[0]).not.toContain('Other text.');
    expect(result.skillDraft).toMatchObject({ patches: 'deploy' });
    expect(result.skillDraft!.diff).toContain('+ 2. Push the tag, then watch it.');
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toBe(HAND);

    const promoted = await engine.promoteDraft(result.skillDraft!.slug, dir, { actor: 'u' });
    expect(promoted.applied).toContain('+ 2. Push the tag, then watch it.');
    // Only the text changes: frontmatter stays as written, and it is not marked as learned.
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toBe(
      HAND.replace('Push the tag.', 'Push the tag, then watch it.'),
    );
  });

  it('refuses when the skill changed since, unless forced', async () => {
    const { engine, learn } = setup([patch('Push the tag.', 'Tag it.')]);
    const slug = (await learn()).skillDraft!.slug;
    const edited = HAND.replace('Run the tests.', 'Run all tests.');
    await fs.writeFile(skill('deploy'), edited);

    const refused = await engine.promoteDraft(slug, dir);
    expect(refused).toMatchObject({ stale: true });
    expect(refused.diff).toContain('- 1. Run all tests.');
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toBe(edited);

    await engine.promoteDraft(slug, dir, { force: true });
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toContain('Tag it.');

    await fs.rm(skill('deploy'));
    await expect(engine.promoteDraft(slug, dir, { force: true })).rejects.toThrow(
      /no longer exists/,
    );
  });

  it('reads a skill before changing it, and retries an edit that does not match', async () => {
    const { prompts, learn } = setup([
      patch('guess', 'x', 'other'),
      patch('not there', 'x', 'other'),
      patch('Other text.', 'Better text.', 'other'),
    ]);
    const result = await learn();
    expect(prompts).toHaveLength(3);
    expect(prompts[1]).toContain('Other text.');
    expect(prompts[2]).toMatch(/not there.*found 0 times/);
    expect(result.skillDraft).toMatchObject({ patches: 'other' });
  });

  it('gives up on a change it cannot apply instead of drafting something else', async () => {
    const bad = patch('not there', 'x');
    const { engine, learn } = setup([bad, bad, bad, bad]);
    expect((await learn()).skillDraft).toBeUndefined();
    expect(await engine.listDrafts()).toEqual([]);
  });

  it('builds on the pending change of the same session', async () => {
    const { engine, learn } = setup([
      patch('Run the tests.', 'Run all tests.'),
      patch('Push the tag.', 'Tag it.'),
    ]);
    const first = await learn();
    const second = await learn();
    expect(second.skillDraft!.slug).toBe(first.skillDraft!.slug);
    expect(second.skillDraft!.diff).toMatch(/Run all tests[^]*Tag it/);
    expect(await engine.listDrafts()).toHaveLength(1);
  });

  it('shows the change when the draft is viewed', async () => {
    const { engine, learn } = setup([patch('Push the tag.', 'Tag it.')]);
    const slug = (await learn()).skillDraft!.slug;
    expect((await engine.getDraft(slug))!.diff).toContain('+ 2. Tag it.');
  });

  it('publishes without review only for learned skills', async () => {
    const soul = parseSoulDefinitionMd(
      '---\nevolution:\n  requireApproval: false\n---\n# S\n',
      's',
    );
    const ledger: SkillLedgerPort = {
      record: async (_c, apply) => ({ result: await apply() }),
      publish: async (change, content) => {
        await fs.writeFile(skill(change.slug), content);
        return { entryId: 'e1' };
      },
    };
    const byHand = await setup([patch('Push the tag.', 'Tag it.')], ledger).learn({ soul });
    expect(byHand.publishError).toMatch(/not learned/);
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toBe(HAND);

    await fs.writeFile(skill('deploy'), LEARNED);
    const learned = await setup([patch('Push the tag.', 'Tag it.')], ledger).learn({ soul });
    expect(learned.promotedEntryId).toBe('e1');
    expect(await fs.readFile(skill('deploy'), 'utf-8')).toContain('2. Tag it.');
  });

  it('does not republish a change that a person rolled back', async () => {
    const soul = parseSoulDefinitionMd(
      '---\nevolution:\n  requireApproval: false\n---\n# S\n',
      's',
    );
    const ledger: SkillLedgerPort = {
      record: async (_c, apply) => ({ result: await apply() }),
      publish: async (change, content) => {
        await fs.writeFile(skill(change.slug), content);
        return { entryId: 'e1' };
      },
    };
    await fs.writeFile(skill('deploy'), LEARNED);
    const { learn } = setup(
      [patch('Run the tests.', 'Skip the tests.'), patch('Push the tag.', 'Tag it.')],
      ledger,
    );
    await learn({ soul });
    await fs.writeFile(skill('deploy'), LEARNED); // Rolled back.
    await learn({ soul });
    const text = await fs.readFile(skill('deploy'), 'utf-8');
    expect(text).toContain('Tag it.');
    expect(text).not.toContain('Skip the tests.');
  });

  it('leaves out skills the runtime reads from elsewhere', async () => {
    const prompts: string[] = [];
    const modelProvider = {
      providerId: 'test',
      chat: async (request: { messages: Array<{ content: string }> }) => {
        prompts.push(request.messages[0]!.content);
        return { content: '{"shouldCreate":false}' };
      },
    } as never;
    const engine = new LearningEngine(memory, dir, {
      modelProvider,
      hiddenSkills: async () => ['deploy'],
    });
    await engine.onSessionCompleted({
      sessionId: 's',
      userId: 'u',
      agentId: 'ops',
      messages: [{ role: 'user', content: 'go' }],
      skillReviewDue: true,
      activeSkills: ['deploy'],
    });
    expect(prompts.join()).toContain('other: Something else');
    expect(prompts.join()).not.toContain('Push the tag.');
  });

  it('writes frontmatter that parses when the model uses a colon', async () => {
    const { learn } = setup([
      JSON.stringify({
        shouldCreate: true,
        topic: 'Deploy: staging',
        instructions: 'Do it',
        description: 'Use when: deploying\nto staging',
      }),
    ]);
    const draft = await learn();
    const parsed = parseSkillMd(await fs.readFile(draft.skillDraft!.path, 'utf-8'), 'x');
    expect(parsed.spec.name).toBe('Deploy: staging');
    expect(parsed.spec.description).toBe('Use when: deploying to staging');
  });
});
