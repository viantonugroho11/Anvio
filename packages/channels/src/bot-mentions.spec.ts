import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboundMessage } from '@anvio/core';
import type { BaseChannelAdapter } from './base-channel-adapter.js';
import { DiscordChannel } from './discord.js';
import { MattermostChannel } from './mattermost.js';
import { TeamsChannel } from './teams.js';

const update = vi.fn(async (_id: string, _patch: { metadata: unknown }) => undefined);

const options = {
  botToken: 'token',
  serverUrl: 'https://mm.example',
  sessionBridge: { resolveOrCreate: async () => ({ id: 's1', metadata: {} }) },
  sessions: { update },
} as never;

function collect(channel: BaseChannelAdapter): InboundMessage[] {
  const received: InboundMessage[] = [];
  channel.onMessage(async (message) => {
    received.push(message);
  });
  return received;
}

beforeEach(() => {
  update.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Discord', () => {
  async function inbound(content: string, mentions: Array<{ id: string }>) {
    const channel = new DiscordChannel(options);
    const received = collect(channel);
    const gateway = channel as unknown as { handleGatewayMessage(raw: string): Promise<void> };
    await gateway.handleGatewayMessage(
      JSON.stringify({ op: 0, t: 'READY', s: 1, d: { session_id: 'x', user: { id: '99' } } }),
    );
    await gateway.handleGatewayMessage(
      JSON.stringify({
        op: 0,
        t: 'MESSAGE_CREATE',
        s: 2,
        d: { id: 'm1', channel_id: '5', content, author: { id: '1' }, mentions },
      }),
    );
    return received[0]!;
  }

  it.each(['<@99> /mention-only', '<@!99> /mention-only'])(
    'reads a command in %j',
    async (text) => {
      expect(await inbound(text, [{ id: '99' }])).toMatchObject({
        content: '/mention-only',
        metadata: { mentionedBot: true },
      });
    },
  );

  it('tells a mention of the bot from a mention of someone else', async () => {
    expect((await inbound('<@99> hi', [{ id: '99' }])).metadata).toEqual({ mentionedBot: true });
    expect((await inbound('<@7> hi', [{ id: '7' }])).metadata).toEqual({ mentionedBot: false });
  });
});

describe('Mattermost', () => {
  async function inbound(message: string, extra: { root_id?: string; type?: string } = {}) {
    vi.stubGlobal(
      'WebSocket',
      class {
        addEventListener() {}
        close() {}
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 'BOT', username: 'anvio.bot' }))),
    );
    const channel = new MattermostChannel(options);
    const received = collect(channel);
    await channel.start();
    await (
      channel as unknown as { handlePosted(post: string, type?: string): Promise<void> }
    ).handlePosted(
      JSON.stringify({
        id: 'p1',
        channel_id: 'c1',
        user_id: 'u1',
        message,
        root_id: extra.root_id ?? '',
      }),
      extra.type ?? 'O',
    );
    return received[0]!;
  }

  it('answers a channel mention in a thread and reads the command', async () => {
    expect(await inbound('@anvio.bot /mention-only')).toMatchObject({
      content: '/mention-only',
      channelThreadId: 'channel:c1:thread:p1',
      metadata: { mentionedBot: true, topLevel: false },
    });
    expect(update.mock.calls[0]![1].metadata).toEqual({
      mattermost: { channelId: 'c1', rootId: 'p1' },
    });
  });

  it('reports a channel post without a mention as top-level', async () => {
    expect(await inbound('hello')).toMatchObject({
      channelThreadId: 'channel:c1',
      metadata: { mentionedBot: false, topLevel: true },
    });
  });

  it('keeps the thread of a reply, and answers a direct message without one', async () => {
    expect(await inbound('@anvio.bot hi', { root_id: 'p0' })).toMatchObject({
      channelThreadId: 'channel:c1:thread:p0',
      metadata: { topLevel: false },
    });
    expect(await inbound('@anvio.bot hi', { type: 'D' })).toMatchObject({
      channelThreadId: 'channel:c1',
      metadata: { topLevel: false },
    });
  });

  it.each([
    ['thanks @Anvio.Bot.', true],
    ['@anvio.bot2 hi', false],
    ['@anvioxbot hi', false],
    ['mail me@anvio.bot', false],
  ])('%j mentions the bot: %s', async (text, mentionedBot) => {
    expect((await inbound(text)).metadata).toMatchObject({ mentionedBot });
  });
});

describe('Teams', () => {
  async function inbound(text: string, mentionedId?: string) {
    const channel = new TeamsChannel(options);
    const received = collect(channel);
    await channel.handleActivity({
      type: 'message',
      text,
      from: { id: 'u1' },
      recipient: { id: '28:bot' },
      conversation: { id: '19:abc;messageid=1' },
      entities: mentionedId
        ? [{ type: 'mention', text: '<at>Anvio</at>', mentioned: { id: mentionedId } }]
        : [],
    });
    return received[0]!;
  }

  it('reports mentions and reads a command after one', async () => {
    expect(await inbound('<at>Anvio</at> /mention-only', '28:bot')).toMatchObject({
      content: '/mention-only',
      metadata: { mentionedBot: true },
    });
    expect(await inbound('<at>Anvio</at> /help', '29:someone')).toMatchObject({
      content: '<at>Anvio</at> /help',
      metadata: { mentionedBot: false },
    });
    expect((await inbound('hi')).metadata).toEqual({ mentionedBot: false });
  });
});
