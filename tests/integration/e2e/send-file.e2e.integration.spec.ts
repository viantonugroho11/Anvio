/** `anvio_channel__send_file` from a model tool call to the channel, through the real platform. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  bootE2E,
  lastToolResult,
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

async function runSendFile(path: string) {
  let toolResult: string | undefined;
  const provider = new ProgrammableProvider((req) => {
    toolResult = lastToolResult(req);
    if (toolResult !== undefined) return { text: 'finished' };
    return { toolCalls: [{ name: 'anvio_channel__send_file', arguments: { path } }] };
  });
  harness = await bootE2E({
    provider,
    files: { 'report.md': '# Report', 'connections/token.json': '{"token":"t"}' },
  });
  const sessionId = await harness.say('send me the file');
  await harness.reply(sessionId, 0, 10_000);
  return {
    toolResult,
    attachments: harness.channel.outbox.filter((e) => e.kind === 'attachment'),
  };
}

describe('send_file', () => {
  it('delivers a workspace file to the conversation', async () => {
    const { attachments } = await runSendFile('report.md');
    expect(attachments).toMatchObject([{ filename: 'report.md', bytes: 8 }]);
  }, 30_000);

  it('refuses stored credentials and tells the model why', async () => {
    const { attachments, toolResult } = await runSendFile('connections/token.json');
    expect(attachments).toEqual([]);
    expect(toolResult).toMatch(/Refusing to send/);
  }, 30_000);
});
