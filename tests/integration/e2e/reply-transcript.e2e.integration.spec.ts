/** What a turn leaves in the transcript, through the real platform. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  bootE2E,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
  type E2EOptions,
  type ModelStep,
} from './harness.js';

let harness: E2EHarness | undefined;
afterEach(async () => {
  if (!harness) return;
  await harness.shutdown();
  await removeWorkspace(harness.workspacePath);
  harness = undefined;
});

const reply = (text: string): ModelStep => ({
  toolCalls: [{ name: 'anvio_channel__reply', arguments: { text } }],
});

async function transcriptOf(
  steps: ModelStep[],
  channelType?: E2EOptions['channelType'],
): Promise<string | undefined> {
  const provider = new ProgrammableProvider((_req, index) => steps[index]!);
  harness = await bootE2E({ provider, channelType });
  const sessionId = await harness.say('any news?');
  await harness.waitForStatus(sessionId, 'completed', 10_000);
  const stored = await harness.platform.workspace.sessions.get(sessionId);
  return stored?.messages.at(-1)?.content;
}

describe('the stored answer', () => {
  it('is what was sent with the reply tool, not the closing remark', async () => {
    const steps = [
      reply('Two dashboards found.'),
      reply('Both are healthy.'),
      { text: 'Sent it.' },
    ];
    expect(await transcriptOf(steps)).toBe('Two dashboards found.\n\nBoth are healthy.');
  }, 30_000);

  it('is the plain text when the reply tool was not used', async () => {
    expect(await transcriptOf([{ text: 'All good.' }])).toBe('All good.');
  }, 30_000);

  it('holds both on a channel that also shows the plain text', async () => {
    const steps = [reply('Two dashboards found.'), { text: 'Anything else?' }];
    expect(await transcriptOf(steps, 'cli')).toBe('Two dashboards found.\n\nAnything else?');
  }, 30_000);
});
