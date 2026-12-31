import { describe, expect, it } from 'vitest';
import type { SlashCommandContext } from '@anvio/core';
import { createOneOnOneCommand, type ThreadOwnerPort } from './one-on-one-command.js';

function fakeHarness(): ThreadOwnerPort {
  const owners = new Map<string, string>();
  return {
    async setThreadOwner(channel, threadId, userId) {
      const key = `${channel}:${threadId}`;
      const previousOwner = owners.get(key);
      if (userId) owners.set(key, userId);
      else owners.delete(key);
      return { previousOwner };
    },
    async getThreadOwner(channel, threadId) {
      return owners.get(`${channel}:${threadId}`);
    },
  };
}

const ctx = (userId: string, args: string[] = [], channel = 'slack'): SlashCommandContext => ({
  channel,
  sessionId: 's1',
  userId,
  threadId: 't1',
  isDm: false,
  argsRaw: args.join(' '),
  argsList: args,
});

describe('/1on1', () => {
  it('locks, refuses takeover and foreign release, then unlocks', async () => {
    const cmd = createOneOnOneCommand(fakeHarness());
    expect((await cmd.handler(ctx('U1'))).reply).toContain('1on1 with <@U1>. I won');
    expect((await cmd.handler(ctx('U2'))).reply).toContain('already a 1on1 with <@U1>');
    expect((await cmd.handler(ctx('U2', ['off']))).reply).toContain('Only <@U1>');
    expect((await cmd.handler(ctx('U2', ['status']))).reply).toContain('<@U1>');
    expect((await cmd.handler(ctx('U1', ['off']))).reply).toContain('ended by <@U1>');
    expect((await cmd.handler(ctx('U1', ['status']))).reply).toBe(
      'There is no 1on1 in this thread.',
    );
  });

  it('mentions the bare platform id for prefixed session user ids', async () => {
    const cmd = createOneOnOneCommand(fakeHarness());
    await cmd.handler(ctx('slack:U1'));
    expect((await cmd.handler(ctx('slack:U2'))).reply).toBe(
      'This thread is already a 1on1 with <@U1>.',
    );
  });

  it('shows no raw ids on channels that do not turn them into names', async () => {
    const cmd = createOneOnOneCommand(fakeHarness());
    const say = async (user: string, ...args: string[]) =>
      (await cmd.handler(ctx(`telegram:${user}`, args, 'telegram'))).reply;
    expect(await say('1')).toBe(
      "🔒 1on1 with you. I won't answer anyone else in this thread. To end it, send `/1on1 off`.",
    );
    expect(await say('1', 'status')).toBe('🔒 1on1 with you.');
    expect(await say('2')).toBe('This thread is already a 1on1 with someone else.');
    expect(await say('2', 'off')).toBe('Only the person who started it can end this 1on1.');
    expect(await say('1', 'off')).toMatch(/^🔓 1on1 ended\. Anyone/);
  });

  it('rejects channels without stable user ids', async () => {
    const res = await createOneOnOneCommand(fakeHarness()).handler(ctx('+62811', [], 'sms'));
    expect(res).toEqual({ swallow: true, reply: '/1on1 is not supported on sms.' });
  });
});
