import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChannelAdapter, OutboundMessage, SessionStore } from '@anvio/core';
import { ChannelHub } from './channel-hub.js';
import { TelegramChannel } from './telegram.js';

const save = { label: 'Save', command: '/promote check-health', once: true };
const view = { label: 'View', command: '/draft check-health' };

function telegram() {
  const calls: Array<{ method: string; body: Record<string, never> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      calls.push({ method: String(url).split('/').pop() ?? '', body });
      return { json: async () => ({ ok: true, result: {} }) } as unknown as Response;
    }),
  );
  const session = { id: 's1', metadata: { telegram: { chatId: 42 } } };
  const channel = new TelegramChannel({
    botToken: 't',
    sessionBridge: { resolveOrCreate: async () => session } as never,
    sessions: { get: async () => session } as unknown as SessionStore,
  });
  const inbound = vi.fn(async () => {});
  channel.onMessage(inbound);
  const press = (data: string) =>
    (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: {
        id: 'cb',
        data,
        message: { chat: { id: 42, type: 'private' }, message_id: 9 },
        from: { id: 7 },
      },
    });
  return { channel, calls, inbound, press };
}

afterEach(() => vi.unstubAllGlobals());

describe('message actions', () => {
  it('are buttons on Telegram, and text when the command does not fit in one', async () => {
    const { channel, calls } = telegram();
    const long = { label: 'Long', command: `/draft ${'x'.repeat(60)}` };
    await channel.sendMessage('s1', {
      sessionId: 's1',
      type: 'done',
      content: 'Ready',
      actions: [save, view, long],
    });
    const { body } = calls.find((c) => c.method === 'sendMessage')!;
    expect(body.text).toBe(`Ready\n\nLong: ${long.command}`);
    expect(body.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Save', callback_data: '1:/promote check-health' },
          { text: 'View', callback_data: 'c:/draft check-health' },
        ],
      ],
    });
  });

  it('run their command as the person who pressed, and only settling ones go away', async () => {
    const { calls, inbound, press } = telegram();
    await press('c:/draft check-health');
    expect(calls.map((c) => c.method)).toEqual(['answerCallbackQuery']);
    await press('1:/promote check-health');
    expect(calls.map((c) => c.method)).toContain('editMessageReplyMarkup');
    expect(inbound).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sessionId: 's1',
        userId: 'telegram:7',
        content: '/promote check-health',
        metadata: { isDm: true },
      }),
    );
  });

  it('are text on a channel without buttons', async () => {
    const hub = new ChannelHub();
    const sent: OutboundMessage[] = [];
    hub.register({
      channelType: 'slack',
      sendMessage: async (_id, message) => void sent.push(message),
    } as ChannelAdapter);
    await hub.sendMessage('slack', 's1', {
      sessionId: 's1',
      type: 'done',
      content: 'Ready',
      actions: [save, view],
    });
    expect(sent[0]).toEqual({
      sessionId: 's1',
      type: 'done',
      content: 'Ready\n\nSave: /promote check-health\nView: /draft check-health',
    });
  });
});
