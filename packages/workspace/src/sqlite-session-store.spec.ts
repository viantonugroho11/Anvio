import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SessionStore } from '@anvio/core';
import { FilesystemStorageProvider } from '@anvio/storage';
import { createSessionStore, FilesystemSessionStore } from './index.js';
import { SqliteSessionStore } from './sqlite-session-store.js';

describe('SqliteSessionStore', () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-sqlite-'));
    dbPath = path.join(tmpDir, 'state.db');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('creates and retrieves sessions', async () => {
    const mod = await import('better-sqlite3');
    const store = new SqliteSessionStore(new mod.default(dbPath));

    const created = await store.create({
      userId: 'u1',
      agentName: 'architect',
      channel: 'telegram',
      messages: [],
      status: 'idle',
    });

    const loaded = await store.get(created.id);
    expect(loaded?.agentName).toBe('architect');
    store.close();
  });

  it('finds session by channel thread', async () => {
    const mod = await import('better-sqlite3');
    const store = new SqliteSessionStore(new mod.default(dbPath));

    await store.create({
      userId: 'u1',
      agentName: 'architect',
      channel: 'slack',
      messages: [],
      status: 'idle',
      channelThread: { channel: 'slack', threadId: 'T123' },
    });

    const found = await store.getByChannelThread('slack', 'T123');
    expect(found?.channel).toBe('slack');
    store.close();
  });

  it('searches messages via FTS', async () => {
    const mod = await import('better-sqlite3');
    const store = new SqliteSessionStore(new mod.default(dbPath));

    await store.create({
      userId: 'u1',
      agentName: 'architect',
      channel: 'cli',
      messages: [{ role: 'user', content: 'implement JWT middleware' }],
      status: 'completed',
    });

    const hits = await store.searchMessages('u1', 'JWT middleware', 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.snippet).toContain('JWT');
    store.close();
  });

  it('finds a stem when no message has the exact word', async () => {
    const mod = await import('better-sqlite3');
    const store = new SqliteSessionStore(new mod.default(dbPath));
    await store.create(chat('u1', 'we deploy with helm'));

    const hits = await store.searchMessages('u1', 'deploying');
    expect(hits.map((h) => h.snippet)).toEqual(['we deploy with helm']);
    store.close();
  });

  it('takes over the JSON sessions once, and leaves the files', async () => {
    const files = new FilesystemSessionStore(new FilesystemStorageProvider(tmpDir));
    const old = await files.create({
      ...chat('u1', 'grafana is down'),
      channelThread: { channel: 'telegram', threadId: 't1' },
      metadata: { vendorSessions: { 'claude-code': 'v1' } },
    });

    const store = (await createSessionStore(
      { provider: 'sqlite', basePath: '.' },
      tmpDir,
    )) as SqliteSessionStore;
    expect(await store.get(old.id)).toMatchObject(old);
    expect(await store.searchMessages('u1', 'grafana')).toHaveLength(1);
    await store.update(old.id, { messages: [] });
    store.close();

    const reopened = (await createSessionStore(
      { provider: 'sqlite', basePath: '.' },
      tmpDir,
    )) as SqliteSessionStore;
    expect((await reopened.get(old.id))?.messages).toEqual([]);
    reopened.close();
    expect(await files.get(old.id)).toEqual(old);
  });
});

function chat(userId: string, content: string) {
  return {
    userId,
    agentName: 'assistant',
    channel: 'telegram',
    messages: [{ role: 'user' as const, content }],
    status: 'completed' as const,
  };
}

describe.each(['filesystem', 'sqlite'] as const)('searchMessages (%s)', (provider) => {
  let dir: string;
  let store: SessionStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-search-'));
    store = await createSessionStore({ provider, basePath: '.' }, dir);
  });

  afterEach(async () => {
    if (store instanceof SqliteSessionStore) store.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("never returns another person's messages", async () => {
    await store.create(chat('u1', 'grafana password reset'));
    await store.create(chat('u2', 'grafana is slow'));

    const hits = await store.searchMessages!('u2', 'grafana');
    expect(hits.map((h) => h.snippet)).toEqual(['grafana is slow']);
    expect(await store.searchMessages!('u3', 'grafana')).toEqual([]);
    expect(await store.searchMessages!('u3', '')).toEqual([]);
  });

  it('answers a whole question about an old chat', async () => {
    await store.create(chat('u1', 'ada bug search_tools di workbench MCP'));
    await store.create(chat('u1', 'kita makan apa'));

    const hits = await store.searchMessages!('u1', 'kemarin kita bahas bug search_tools apa');
    expect(hits[0]?.snippet).toContain('search_tools');
  });

  it('does not treat a query as FTS syntax', async () => {
    await store.create(chat('u1', 'error: foo-bar failed'));
    expect(await store.searchMessages!('u1', '"foo-bar" AND (x* OR')).toHaveLength(1);
  });
});
