import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboundMessage } from '@anvio/core';
import { detectSlackMentions, SlackChannel } from './slack.js';

describe('detectSlackMentions', () => {
  it('detects the bot mention', () => {
    expect(detectSlackMentions('<@UBOT> deploy please', 'UBOT')).toEqual({ mentionedBot: true, mentionedOther: false });
  });

  it('detects other users, including labelled mentions', () => {
    expect(detectSlackMentions('ask <@U123|alice> instead', 'UBOT')).toEqual({ mentionedBot: false, mentionedOther: true });
  });

  it('reports both when bot and others are mentioned', () => {
    expect(detectSlackMentions('<@UBOT> loop in <@W9>', 'UBOT')).toEqual({ mentionedBot: true, mentionedOther: true });
  });

  it('reports nothing when the bot id is unknown', () => {
    expect(detectSlackMentions('<@UBOT> hi', undefined)).toEqual({ mentionedBot: false, mentionedOther: false });
  });
});

describe('slash commands behind a bot mention', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function inboundFor(text: string): Promise<InboundMessage> {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, user_id: 'UBOT' }))),
    );
    const slack = new SlackChannel({
      botToken: 'xoxb-test',
      appToken: 'xapp-test',
      defaultAgent: 'assistant',
      sessionBridge: { resolveOrCreate: async () => ({ id: 's1', metadata: { slack: {} } }) },
      sessions: {},
    } as unknown as ConstructorParameters<typeof SlackChannel>[0]);
    const received: InboundMessage[] = [];
    slack.onMessage(async (message) => {
      received.push(message);
    });
    await (
      slack as unknown as { handleSocketMessage(raw: string): Promise<void> }
    ).handleSocketMessage(
      JSON.stringify({
        type: 'events_api',
        payload: { event: { type: 'message', channel: 'C1', user: 'U1', text } },
      }),
    );
    expect(received).toHaveLength(1);
    return received[0]!;
  }

  it.each([
    ['<@UBOT> /1on1', '/1on1'],
    ['<@UBOT|anvio>  /1on1 off', '/1on1 off'],
    ['/help', '/help'],
  ])('passes %j on as %j', async (text, content) => {
    expect((await inboundFor(text)).content).toBe(content);
  });

  it('still reports the bot as mentioned', async () => {
    expect((await inboundFor('<@UBOT> /1on1')).metadata).toMatchObject({ mentionedBot: true });
  });

  it.each(['<@UBOT> hello', '<@U123> /1on1', 'try <@UBOT> /1on1'])(
    'leaves %j unchanged',
    async (text) => {
      expect((await inboundFor(text)).content).toBe(text);
    },
  );
});
