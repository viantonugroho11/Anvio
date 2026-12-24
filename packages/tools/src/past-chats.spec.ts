import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolGateway } from './gateway.js';
import { renderToolInstructions } from './tool-descriptions.js';

describe('looking up past chats', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-past-'));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  it('searches only for the user of the session, whatever the model asks', async () => {
    const memoryRecall = vi.fn(async () => []);
    const searchSessions = vi.fn(async () => []);
    const gateway = await ToolGateway.load(dir, { memoryRecall, searchSessions });
    const ctx = { sessionId: 's1', agentId: 'a', userId: 'me' };
    const args = { query: 'grafana', userId: 'someone-else' };

    await gateway.call({ name: 'anvio_tools__memory_recall', arguments: args }, ctx);
    await gateway.call({ name: 'anvio_tools__session_search', arguments: args }, ctx);

    expect(memoryRecall).toHaveBeenCalledWith('me', 'grafana', 10);
    expect(searchSessions).toHaveBeenCalledWith('me', 'grafana', 10);
  });

  it('tells the agent that past chats are stored, if it can search them', () => {
    expect(renderToolInstructions(['anvio_tools__session_search'])).toContain(
      'Past chats with this user are stored',
    );
    expect(renderToolInstructions(['anvio_tools__todo'])).not.toContain('Past chats');
  });
});
