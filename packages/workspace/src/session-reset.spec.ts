import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSession, type SessionStore } from '@anvio/core';
import { FilesystemStorageProvider } from '@anvio/storage';
import { FilesystemSessionStore } from './index.js';
import { openSqliteSessionStore } from './sqlite-session-store.js';

describe.each(['filesystem', 'sqlite'])('resetSession (%s)', (provider) => {
  let root: string;
  let store: SessionStore & { close?(): void };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-reset-'));
    store =
      provider === 'sqlite'
        ? await openSqliteSessionStore(path.join(root, 'state.db'))
        : new FilesystemSessionStore(new FilesystemStorageProvider(root));
  });
  afterEach(async () => {
    store.close?.();
    await fs.rm(root, { recursive: true, force: true });
  });

  const start = () =>
    store.create({
      userId: 'telegram:1',
      agentName: 'assistant',
      channel: 'telegram',
      channelThread: { channel: 'telegram', threadId: '42' },
      messages: [
        { role: 'user', content: 'the grafana dashboard is broken' },
        { role: 'assistant', content: 'fixed' },
      ],
      status: 'awaiting_approval',
      metadata: {
        vendorSessions: { 'claude-code': 'old' },
        agentRunCheckpoint: { label: 'x' },
        skillReviewToolCount: 16,
        approvedTools: ['tool:Bash'],
        memoryReviewTurnCount: 6,
        remote: { host: 'devbox' },
      },
    });

  it('gives the thread a new session, without the vendor transcript', async () => {
    const { id } = await start();
    const fresh = await resetSession(store, id);
    // A turn that was still running saves its result to the old session.
    await store.update(id, { status: 'completed' });

    const live = (await store.getByChannelThread('telegram', '42'))!;
    expect(live).toMatchObject({ id: fresh!.id, messages: [], status: 'idle' });
    expect(live.id).not.toBe(id);
    expect(live.metadata?.vendorSessions).toBeUndefined();
    expect(live.metadata?.agentRunCheckpoint).toBeUndefined();
    expect(live.metadata?.approvedTools).toBeUndefined();
    expect(live.metadata?.remote).toEqual({ host: 'devbox' });
    // They count work in the old chat, which is still reviewed.
    expect(live.metadata?.skillReviewToolCount).toBeUndefined();
    expect(live.metadata?.memoryReviewTurnCount).toBeUndefined();
    expect((await store.get(id))?.metadata?.skillReviewToolCount).toBe(16);
  });

  it('keeps the old messages searchable for their owner only', async () => {
    const { id } = await start();
    await resetSession(store, id);

    const [hit] = await store.searchMessages!('telegram:1', 'grafana');
    expect(hit?.snippet).toContain('grafana dashboard');
    expect(hit?.sessionId).toBe(id);
    expect((await store.get(id))?.messages).toHaveLength(2);
    expect(await store.searchMessages!('telegram:2', 'grafana')).toEqual([]);
  });

  it('does nothing for an unknown session', async () => {
    expect(await resetSession(store, 'missing')).toBeNull();
    expect(await store.list()).toEqual([]);
  });
});
