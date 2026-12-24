/** `/reset` in a chat, through the real platform: a fresh start that loses nothing. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  bootE2E,
  lastToolResult,
  lastUserText,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
} from './harness.js';

let harness: E2EHarness | undefined;
afterEach(async () => {
  if (!harness) return;
  await harness.shutdown();
  await removeWorkspace(harness.workspacePath);
  harness = undefined;
});

describe('/reset', () => {
  it('starts without the old messages, which session_search still finds', async () => {
    let found: string | undefined;
    let firstPrompt: string | undefined;
    const provider = new ProgrammableProvider((req) => {
      if (!lastUserText(req).includes('which code')) return { text: 'noted' };
      // Copied now: the runtime appends to the same array during the turn.
      firstPrompt ??= JSON.stringify(req.messages);
      found = lastToolResult(req);
      if (found !== undefined) return { text: 'finished' };
      return { toolCalls: [{ name: 'session_search', arguments: { query: 'release code' } }] };
    });
    harness = await bootE2E({ provider });

    const oldId = await harness.say('the release code is mango-42');
    await harness.reply(oldId, 0, 10_000);
    await harness.waitForStatus(oldId, 'completed');

    await harness.say('/reset');
    const newId = await harness.say('which code did we pick?');
    expect(newId).not.toBe(oldId);
    expect((await harness.reply(newId)).text).toMatch(/starts fresh/);
    await harness.waitForStatus(newId, 'completed', 10_000);

    expect(firstPrompt).toContain('which code');
    expect(firstPrompt).not.toContain('mango-42');
    expect(found).toContain('mango-42');
  }, 30_000);
});
