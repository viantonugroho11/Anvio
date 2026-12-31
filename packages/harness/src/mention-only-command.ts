import type { ChannelType, SlashCommand } from '@anvio/core';
import { mention } from './one-on-one-command.js';

/** Channels whose adapters report `mentionedBot`; anywhere else the bot would go silent. */
const SUPPORTED_CHANNELS = new Set(['slack', 'telegram', 'discord', 'mattermost', 'teams']);

export interface MentionOnlyPort {
  getThreadOwner(channel: ChannelType, threadId: string): Promise<string | undefined>;
  getMentionOnly(channel: ChannelType, threadId: string): Promise<boolean>;
  setMentionOnly(channel: ChannelType, threadId: string, enabled: boolean): Promise<void>;
}

/** `/mention-only [on|off|status]` — in this thread, answer only messages that mention the bot. */
export function createMentionOnlyCommand(harness: MentionOnlyPort): SlashCommand {
  return {
    name: 'mention-only',
    description: 'Answer only when mentioned in this thread: /mention-only [on|off|status]',
    scope: 'group',
    handler: async (ctx) => {
      if (!SUPPORTED_CHANNELS.has(ctx.channel)) {
        return { swallow: true, reply: `/mention-only is not supported on ${ctx.channel}.` };
      }
      if (ctx.isDm) {
        return { swallow: true, reply: '/mention-only does not apply to a direct message.' };
      }
      const channel = ctx.channel as ChannelType;
      const sub = (ctx.argsList[0] ?? 'on').toLowerCase();

      if (sub === 'status') {
        const enabled = await harness.getMentionOnly(channel, ctx.threadId);
        return {
          swallow: true,
          reply: `Mention-only is ${enabled ? 'on' : 'off'} in this thread.`,
        };
      }
      if (sub !== 'on' && sub !== 'off') {
        return { swallow: true, reply: 'Usage: /mention-only [on|off|status]' };
      }
      const owner = await harness.getThreadOwner(channel, ctx.threadId);
      if (owner && owner !== ctx.userId) {
        const who = mention(channel, owner, 'the person who started it');
        return { swallow: true, reply: `Only ${who} can change this during their 1on1.` };
      }
      await harness.setMentionOnly(channel, ctx.threadId, sub === 'on');
      return {
        swallow: true,
        reply:
          sub === 'on'
            ? 'In this thread I now only answer messages that mention me, until `/mention-only off`.'
            : 'Mention-only is off. Normal engagement rules apply.',
      };
    },
  };
}
