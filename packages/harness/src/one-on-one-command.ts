import type { ChannelType, SlashCommand } from '@anvio/core';

/** Channels whose sender ids are not stable user identities — a lock would be meaningless. */
const UNSUPPORTED_CHANNELS = new Set(['sms', 'email', 'cli', 'rest']);

export interface ThreadOwnerPort {
  setThreadOwner(
    channel: ChannelType,
    threadId: string,
    userId: string | null,
  ): Promise<{ previousOwner?: string }>;
  getThreadOwner(channel: ChannelType, threadId: string): Promise<string | undefined>;
}

/** Channels that show `<@id>` as a person's name; elsewhere it stays a raw id. */
const MENTION_CHANNELS = new Set(['slack', 'discord']);

/** Session user ids are `<channel>:<id>`; mentions need the bare platform id. */
export function mention(channel: string, userId: string, fallback = 'someone else'): string {
  if (!MENTION_CHANNELS.has(channel)) return fallback;
  return `<@${userId.includes(':') ? userId.slice(userId.indexOf(':') + 1) : userId}>`;
}

const NOT_ACTIVE = 'There is no 1on1 in this thread.';

/** `/1on1 [on|off|status]` — lock a thread to the caller (ADR 0032). */
export function createOneOnOneCommand(harness: ThreadOwnerPort): SlashCommand {
  return {
    name: '1on1',
    description: 'Talk to me alone in this thread: /1on1 [on|off|status]',
    scope: 'group',
    handler: async (ctx) => {
      if (UNSUPPORTED_CHANNELS.has(ctx.channel)) {
        return { swallow: true, reply: `/1on1 is not supported on ${ctx.channel}.` };
      }
      const channel = ctx.channel as ChannelType;
      const sub = (ctx.argsList[0] ?? 'on').toLowerCase();
      const owner = await harness.getThreadOwner(channel, ctx.threadId);

      if (sub === 'status') {
        if (!owner) return { swallow: true, reply: NOT_ACTIVE };
        const who = mention(channel, owner, owner === ctx.userId ? 'you' : undefined);
        return { swallow: true, reply: `🔒 1on1 with ${who}.` };
      }
      if (sub === 'off') {
        if (!owner) return { swallow: true, reply: NOT_ACTIVE };
        if (owner !== ctx.userId) {
          const who = mention(channel, owner, 'the person who started it');
          return { swallow: true, reply: `Only ${who} can end this 1on1.` };
        }
        await harness.setThreadOwner(channel, ctx.threadId, null);
        const by = mention(channel, ctx.userId, '');
        return {
          swallow: true,
          reply: `🔓 1on1 ended${by && ` by ${by}`}. Anyone can talk to me in this thread again.`,
        };
      }
      if (sub !== 'on') {
        return { swallow: true, reply: 'Usage: /1on1 [on|off|status]' };
      }
      if (owner && owner !== ctx.userId) {
        const who = mention(channel, owner);
        return { swallow: true, reply: `This thread is already a 1on1 with ${who}.` };
      }
      await harness.setThreadOwner(channel, ctx.threadId, ctx.userId);
      const who = mention(channel, ctx.userId, 'you');
      // Slack keeps a message that starts with `/` for itself.
      const end = channel === 'slack' ? 'mention me with `/1on1 off`' : 'send `/1on1 off`';
      return {
        swallow: true,
        reply: `🔒 1on1 with ${who}. I won't answer anyone else in this thread. To end it, ${end}.`,
      };
    },
  };
}
