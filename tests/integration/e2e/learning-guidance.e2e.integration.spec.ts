/** The agent is told how chats become skills, through the real platform. */
import { afterEach, expect, it } from 'vitest';
import { bootE2E, ProgrammableProvider, removeWorkspace, type E2EHarness } from './harness.js';

let harness: E2EHarness | undefined;
afterEach(async () => {
  if (!harness) return;
  await harness.shutdown();
  await removeWorkspace(harness.workspacePath);
  harness = undefined;
});

it('puts the skill learning settings in the system prompt', async () => {
  const prompts: string[] = [];
  const provider = new ProgrammableProvider((request) => {
    prompts.push(request.systemPrompt ?? '');
    return { text: 'yes' };
  });
  harness = await bootE2E({ provider });
  const sessionId = await harness.say('can a chat become a skill?');
  await harness.waitForStatus(sessionId, 'completed', 10_000);
  expect(prompts[0]).toContain('## Skills learned from chats');
  expect(prompts[0]).toContain('/capture');
}, 30_000);
