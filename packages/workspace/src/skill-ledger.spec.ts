import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  editPrimitive,
  readMutationAudit,
  removePrimitive,
  scaffoldPrimitive,
} from './mutations.js';
import { SkillLedger } from './skill-ledger.js';

describe('SkillLedger', () => {
  let root: string;
  let ledger: SkillLedger;
  const warn = vi.fn();
  const at = (file: string) => path.join(root, file);
  const read = (file: string) => fs.readFile(at(file), 'utf-8');
  const exists = (file: string) =>
    fs.access(at(file)).then(
      () => true,
      () => false,
    );
  const write = async (file: string, content: string | Buffer) => {
    await fs.mkdir(path.dirname(at(file)), { recursive: true });
    await fs.writeFile(at(file), content);
  };
  const change = (slug: string) => ({ slug, action: 'install' as const, actor: 'tester' });
  const put = (slug: string, content: string) =>
    ledger.record(change(slug), () => write(`skills/${slug}.md`, content));

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-ledger-'));
    warn.mockReset();
    ledger = new SkillLedger(root, { warn });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('restores the content before a change, and can undo that rollback', async () => {
    await put('deploy', 'v1');
    const { entryId } = await put('deploy', 'v2');

    const undone = await ledger.rollback(entryId!, { actor: 'tester' });
    expect(undone.status).toBe('restored');
    expect(await read('skills/deploy.md')).toBe('v1');

    await ledger.rollback(undone.entryId!, { actor: 'tester' });
    expect(await read('skills/deploy.md')).toBe('v2');
    expect((await ledger.history('deploy')).map((e) => e.action)).toEqual([
      'rollback',
      'rollback',
      'install',
      'install',
    ]);
  });

  it('restores a removed folder with binary files, modes and its install record', async () => {
    const manifest =
      'apiVersion: anvio.io/v1\nkind: SkillManifest\nspec:\n  installed:\n    - { slug: arxiv, version: 1.0.0 }\n    - { slug: other, version: 2.0.0 }\n';
    const binary = Buffer.from([0, 255, 254, 10]);
    await write('skills/arxiv/SKILL.md', 'arxiv');
    await write('skills/arxiv/scripts/run.sh', binary);
    await fs.chmod(at('skills/arxiv/scripts/run.sh'), 0o755);
    await write('skills/_installed/manifest.yaml', manifest);

    const { entryId } = await ledger.record({ ...change('arxiv'), action: 'rm' }, async () => {
      await fs.rm(at('skills/arxiv'), { recursive: true });
      await write('skills/_installed/manifest.yaml', manifest.replace(/.*arxiv.*\n/, ''));
    });
    await ledger.rollback(entryId!, { actor: 'tester' });

    expect(await fs.readFile(at('skills/arxiv/scripts/run.sh'))).toEqual(binary);
    expect((await fs.stat(at('skills/arxiv/scripts/run.sh'))).mode & 0o777).toBe(0o755);
    const restored = await read('skills/_installed/manifest.yaml');
    expect(restored).toContain('slug: arxiv');
    expect(restored).toContain('slug: other');
  });

  it('removes what an install added, without leaving empty folders', async () => {
    const { entryId } = await ledger.record(change('arxiv'), async () => {
      await write('skills/arxiv/SKILL.md', 'a');
      await write('skills/arxiv/scripts/x.py', 'x');
    });
    await ledger.rollback(entryId!, { actor: 'tester' });
    expect(await exists('skills/arxiv')).toBe(false);
    expect(await exists('skills')).toBe(true);
  });

  it('refuses with a diff when the skill changed since, unless forced', async () => {
    await put('deploy', 'v1');
    const { entryId } = await put('deploy', 'v2');
    await write('skills/deploy.md', 'edited by hand');

    const refused = await ledger.rollback(entryId!, { actor: 'tester' });
    expect(refused).toMatchObject({ status: 'conflict' });
    expect(refused.diff).toContain('- edited by hand');
    expect(refused.diff).toContain('+ v1');
    expect(await read('skills/deploy.md')).toBe('edited by hand');

    const forced = await ledger.rollback(entryId!, { actor: 'tester', force: true });
    expect(await read('skills/deploy.md')).toBe('v1');
    await ledger.rollback(forced.entryId!, { actor: 'tester' });
    expect(await read('skills/deploy.md')).toBe('edited by hand');
  });

  it('changes nothing when a stored copy is missing or altered', async () => {
    await put('deploy', 'v1');
    const { entryId } = await put('deploy', 'v2');
    const before = (await ledger.history('deploy'))[0]!.files![0]!.before!;

    await fs.writeFile(at(`audit/blobs/${before}`), 'tampered');
    await expect(ledger.rollback(entryId!, { actor: 't' })).rejects.toThrow(/does not match/);
    await fs.rm(at(`audit/blobs/${before}`));
    await expect(ledger.rollback(entryId!, { actor: 't' })).rejects.toThrow(/no longer stored/);
    expect(await read('skills/deploy.md')).toBe('v2');
  });

  it('refuses log entries that point outside the skill', async () => {
    await put('deploy', 'v1');
    const log = at('audit/mutations.jsonl');
    const original = await fs.readFile(log, 'utf-8');
    const id = (await ledger.history())[0]!.id!;
    await write('agents/a.md', 'v1');
    for (const target of [
      'agents/a.md',
      'skills/../agents/a.md',
      'skills/deploy/../../agents/a.md',
      'skills/other.md',
    ]) {
      await fs.writeFile(log, original.replace('skills/deploy.md', target));
      await expect(ledger.rollback(id, { actor: 't', force: true })).rejects.toThrow(/outside/);
    }
    expect(await exists('agents/a.md')).toBe(true);
  });

  it('does not write through a symlink that leaves the skills folder', async () => {
    const { entryId } = await ledger.record(change('deploy'), () =>
      write('skills/deploy/SKILL.md', 'v1'),
    );
    await write('outside/SKILL.md', 'v1');
    await fs.rm(at('skills/deploy'), { recursive: true });
    await fs.symlink(at('outside'), at('skills/deploy'));
    await expect(ledger.rollback(entryId!, { actor: 't', force: true })).rejects.toThrow();
    expect(await read('outside/SKILL.md')).toBe('v1');
  });

  it('does not offer a partial rollback when a skill holds links', async () => {
    const { entryId } = await ledger.record(change('linked'), async () => {
      await write('skills/linked/SKILL.md', 'a');
      await fs.symlink(at('skills/linked/SKILL.md'), at('skills/linked/alias.md'));
    });
    await expect(ledger.rollback(entryId!, { actor: 't' })).rejects.toThrow(/alias\.md/);
    expect(await exists('skills/linked/SKILL.md')).toBe(true);
  });

  describe('when the ledger cannot be written', () => {
    beforeEach(() => write('audit', 'a file where the folder should be'));

    it('lets a change made by a person through, with a warning', async () => {
      const { entryId } = await put('deploy', 'v1');
      expect(entryId).toBeUndefined();
      expect(await read('skills/deploy.md')).toBe('v1');
      expect(warn).toHaveBeenCalledOnce();
    });

    it('publishes nothing without a person', async () => {
      await expect(
        ledger.publish({ ...change('deploy'), action: 'promote' }, 'v1'),
      ).rejects.toThrow();
      expect(await exists('skills/deploy.md')).toBe(false);
    });
  });

  it('publish logs the change and can be rolled back', async () => {
    const { entryId } = await ledger.publish({ ...change('deploy'), action: 'promote' }, 'v1');
    expect(await read('skills/deploy.md')).toBe('v1');
    await ledger.rollback(entryId!, { actor: 't' });
    expect(await exists('skills/deploy.md')).toBe(false);
  });

  it('logs that a failed publish did not happen', async () => {
    await write('outside.md', 'not a skill');
    await fs.mkdir(at('skills'));
    await fs.symlink(at('outside.md'), at('skills/deploy.md'));
    await expect(
      ledger.publish({ ...change('deploy'), action: 'promote' }, 'v1'),
    ).rejects.toThrow();
    expect(await read('outside.md')).toBe('not a skill');
    const [latest, first] = await ledger.history('deploy');
    expect(latest).toMatchObject({ action: 'rollback', rollbackOf: first!.id });
  });

  it('logs what a failed change left behind and passes the error on', async () => {
    await expect(
      ledger.record(change('deploy'), async () => {
        await write('skills/deploy.md', 'half');
        throw new Error('disk full');
      }),
    ).rejects.toThrow('disk full');
    const [entry] = await ledger.history('deploy');
    await ledger.rollback(entry!.id!, { actor: 't' });
    expect(await exists('skills/deploy.md')).toBe(false);
  });

  it('drops the oldest stored copies over the size limit and keeps the log', async () => {
    ledger = new SkillLedger(root, { warn, maxBlobBytes: 250 });
    const ids: string[] = [];
    for (const letter of ['a', 'b', 'c', 'd']) {
      ids.push((await put('deploy', letter.repeat(100))).entryId!);
      // Copies written in the last hour are never dropped.
      const old = new Date(Date.now() - 2 * 3600_000);
      for (const blob of await fs.readdir(at('audit/blobs'))) {
        await fs.utimes(at(`audit/blobs/${blob}`), old, old);
      }
    }
    await put('deploy', 'e'.repeat(100));

    expect(await ledger.history('deploy')).toHaveLength(5);
    await expect(ledger.rollback(ids[1]!, { actor: 't', force: true })).rejects.toThrow(
      /no longer stored/,
    );
    const latest = (await ledger.history('deploy'))[0]!;
    await ledger.rollback(latest.id!, { actor: 't' });
    expect(await read('skills/deploy.md')).toBe('d'.repeat(100));
  });

  it('covers /new, /edit and /rm of skills, and leaves other primitives as they were', async () => {
    const by = { actor: 'u1', channel: 'telegram', sessionId: 's1' };
    await scaffoldPrimitive(root, 'skill', 'deploy', { ...by, body: 'v1' });
    await editPrimitive(root, 'skill', 'deploy', { ...by, body: 'v2' });
    await removePrimitive(root, 'skill', 'deploy', { ...by, reason: 'unused' });
    await scaffoldPrimitive(root, 'agent', 'a', by);

    const [rm, edit, created] = await ledger.history('deploy');
    expect([created!.action, edit!.action, rm!.action]).toEqual(['new', 'edit', 'rm']);
    expect(rm).toMatchObject({ actor: 'u1', sessionId: 's1', reason: 'unused' });
    await ledger.rollback(rm!.id!, { actor: 't' });
    expect(await read('skills/deploy.md')).toBe('v2');

    const agent = (await readMutationAudit(root)).find((r) => r.primitive === 'agent');
    expect(agent).toMatchObject({ action: 'new', slug: 'a' });
    expect(agent!.id).toBeUndefined();
  });

  it('lists entries from before the ledger but cannot roll them back', async () => {
    await write(
      'audit/mutations.jsonl',
      '{"ts":"2026-01-01T00:00:00.000Z","actor":"u","primitive":"skill","slug":"old","action":"edit"}\n',
    );
    expect(await ledger.history('old')).toHaveLength(1);
    await expect(ledger.rollback('nope', { actor: 't' })).rejects.toThrow(/No skill change/);
  });

  it('keeps every entry when changes overlap', async () => {
    await Promise.all(['a', 'b', 'c'].map((c) => put('deploy', c)));
    const entries = await ledger.history('deploy');
    expect(entries).toHaveLength(3);
    // Each change starts from the state the previous one left.
    expect(entries[0]!.files![0]!.before).toBe(entries[1]!.files![0]!.after);
  });
});
