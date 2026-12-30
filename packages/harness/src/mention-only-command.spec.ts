import { describe, expect, it } from 'vitest';
import type { SlashCommandContext } from '@anvio/core';
import { createMentionOnlyCommand, type MentionOnlyPort } from './mention-only-command.js';

function setup(owner?: string) {
  let enabled = false;
  const harness: MentionOnlyPort = {
    getThreadOwner: async () => owner,
    getMentionOnly: async () => enabled,
    setMentionOnly: async (_channel, _threadId, value) => {
      enabled = value;
    },
  };
  const command = createMentionOnlyCommand(harness);
  const run = async (args: string[] = [], over: Partial<SlashCommandContext> = {}) =>
    (
      await command.handler({
        channel: 'slack',
        sessionId: 's1',
        userId: 'slack:U1',
        threadId: 't1',
        isDm: false,
        argsRaw: args.join(' '),
        argsList: args,
        ...over,
      })
    ).reply;
  return { run, enabled: () => enabled };
}

describe('/mention-only', () => {
  it('switches on by default, reports and switches off', async () => {
    const { run, enabled } = setup();
    expect(await run(['status'])).toContain('is off');
    expect(await run()).toContain('only answer messages that mention me');
    expect(enabled()).toBe(true);
    expect(await run(['status'])).toContain('is on');
    expect(await run(['off'])).toContain('is off');
    expect(enabled()).toBe(false);
    expect(await run(['maybe'])).toContain('Usage');
  });

  it('is refused where the bot could never be mentioned', async () => {
    const { run, enabled } = setup();
    expect(await run([], { channel: 'whatsapp' })).toContain('not supported on whatsapp');
    expect(await run([], { isDm: true })).toContain('direct message');
    expect(enabled()).toBe(false);
  });

  it.each(['slack', 'telegram', 'discord', 'mattermost', 'teams'])(
    'works on %s',
    async (channel) => {
      const { run, enabled } = setup();
      await run([], { channel });
      expect(enabled()).toBe(true);
    },
  );

  it('leaves a /1on1 thread to its owner', async () => {
    const { run, enabled } = setup('slack:U1');
    expect(await run([], { userId: 'slack:U2' })).toContain('<@U1>');
    expect(enabled()).toBe(false);
    await run();
    expect(enabled()).toBe(true);
  });
});
