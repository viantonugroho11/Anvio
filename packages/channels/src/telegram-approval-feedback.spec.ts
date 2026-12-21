import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionStore } from '@anvio/core';
import { TelegramChannel } from './telegram.js';

interface Call {
  method: string;
  body: Record<string, unknown>;
}

function makeChannel(outcome: { status: string }) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    calls.push({
      method: String(url).split('/').pop() ?? '',
      body: init?.body ? JSON.parse(init.body) : {},
    });
    return { json: async () => ({ ok: true, result: {} }) } as unknown as Response;
  }));

  const sessions = {
    get: async () => ({ id: 's1', metadata: { telegram: { chatId: 42 } } }),
    getByChannelThread: async () => ({ id: 's1', metadata: { telegram: { chatId: 42 } } }),
  } as unknown as SessionStore;

  const onApproval = vi.fn(async () => outcome as never);

  const channel = new TelegramChannel({
    botToken: 't',
    sessionBridge: { resolveOrCreate: vi.fn() } as never,
    sessions,
    onApproval,
  });

  return { channel, calls, onApproval };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Telegram approval callback native toast (#81)', () => {
  // Telegram surfaces the outcome as an ephemeral per-user alert — the clearest
  // UX for an inline button — instead of a thread message.
  it('confirms a successful approval', async () => {
    const { channel, calls, onApproval } = makeChannel({ status: 'resolved' });

    await (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: { id: 'cb', data: 'approve:r1', message: { chat: { id: 42 } }, from: { id: 7 } },
    });

    expect(onApproval).toHaveBeenCalledWith('s1', 'r1', true, 'telegram:7');
    const answer = calls.find((c) => c.method === 'answerCallbackQuery');
    expect(answer?.body.text).toMatch(/approved/i);
    expect(answer?.body.show_alert).toBe(true);
  });

  it('alerts when the tapper is not an approver', async () => {
    const { channel, calls } = makeChannel({ status: 'not_authorized' });

    await (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: { id: 'cb', data: 'approve:r1', message: { chat: { id: 42 } }, from: { id: 7 } },
    });

    const answer = calls.find((c) => c.method === 'answerCallbackQuery');
    expect(answer?.body.text).toMatch(/not an approver/i);
    expect(answer?.body.show_alert).toBe(true);
  });

  it('alerts when the approval was already decided', async () => {
    const { channel, calls } = makeChannel({ status: 'already_resolved' });

    await (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: { id: 'cb', data: 'reject:r1', message: { chat: { id: 42 } }, from: { id: 7 } },
    });

    const answer = calls.find((c) => c.method === 'answerCallbackQuery');
    expect(answer?.body.text).toMatch(/already been decided/i);
    expect(answer?.body.show_alert).toBe(true);
  });

  // A spent prompt must not keep live Approve/Reject buttons.
  it('edits the message to record the outcome and drop the keyboard on resolve', async () => {
    const { channel, calls } = makeChannel({ status: 'resolved' });

    await (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: {
        id: 'cb',
        data: 'approve:r1',
        message: { chat: { id: 42 }, message_id: 99, text: '⚠️ Approval required\nTool: WebSearch' },
        from: { id: 7 },
      },
    });

    const edit = calls.find((c) => c.method === 'editMessageText');
    expect(edit?.body.message_id).toBe(99);
    expect(edit?.body.text).toMatch(/Approval required[\s\S]*✅ Approved/);
    expect(edit?.body.reply_markup).toEqual({ inline_keyboard: [] });
  });

  it('keeps the buttons (no edit) when the tapper is not an approver', async () => {
    const { channel, calls } = makeChannel({ status: 'not_authorized' });

    await (channel as never as { handleUpdate(u: unknown): Promise<void> }).handleUpdate({
      update_id: 1,
      callback_query: {
        id: 'cb',
        data: 'approve:r1',
        message: { chat: { id: 42 }, message_id: 99, text: '⚠️ Approval required' },
        from: { id: 7 },
      },
    });

    expect(calls.find((c) => c.method === 'editMessageText')).toBeUndefined();
  });
});
