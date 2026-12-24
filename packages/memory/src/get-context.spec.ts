import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FilesystemStorageProvider } from '@anvio/storage';
import { createMemoryProvider } from './index.js';

describe('built-in getContext (ADR-0041)', () => {
  it('does not search past sessions; that stays behind memory_recall', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-ctx-'));
    const memory = createMemoryProvider('filesystem', new FilesystemStorageProvider(root));
    await memory.store({
      sessionId: 'old',
      userId: 'u1',
      type: 'fact',
      content: 'deploy uses helm',
    });
    await memory.setMessages('new', [{ role: 'user', content: 'deploy uses helm?' }]);

    const context = await memory.getContext('new', 'u1');
    expect(context.shortTerm).toHaveLength(1);
    expect(context.longTerm).toEqual([]);
    expect(await memory.search!('deploy helm', { userId: 'u1' })).toHaveLength(1);
  });

  it.each([false, true])('finds an entry when only some words match (fts: %s)', async (fts) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-ctx-'));
    const storage = new FilesystemStorageProvider(root);
    const memory = createMemoryProvider('filesystem', storage, undefined, { fts });
    const entry = { sessionId: 'old', type: 'summary' as const, content: 'bug in search_tools' };
    await memory.store({ ...entry, userId: 'u1' });

    const query = 'kemarin kita bahas bug apa';
    expect(await memory.search!(query, { userId: 'u1' })).toHaveLength(1);
    expect(await memory.search!(query, { userId: 'u2' })).toEqual([]);
  });
});
