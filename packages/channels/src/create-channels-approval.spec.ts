import { describe, expect, it, vi } from 'vitest';
import type { ChannelType, SessionStore } from '@anvio/core';
import type { EventBusLike } from '@anvio/events';
import { createApprovalHandler } from './create-channels.js';
import { ChannelHub } from './channel-hub.js';

function setup(opts: {
  harnessOutcome?: { status: string };
  channel?: ChannelType;
  sessionExists?: boolean;
} = {}) {
  const sendMessage = vi.fn(
    async (_channel: ChannelType, _sessionId: string, _message: { content: string }) => {},
  );
  const hub = { sendMessage } as unknown as ChannelHub;
  const publish = vi.fn(async () => {});
  const eventBus = { publish } as unknown as EventBusLike;
  const update = vi.fn(async () => {});
  const sessions = {
    get: async () =>
      opts.sessionExists === false ? undefined : { id: 's1', channel: opts.channel ?? 'discord' },
    update,
  } as unknown as SessionStore;
  const harness = opts.harnessOutcome
    ? { enabled: true, resolveApproval: vi.fn(async () => opts.harnessOutcome as never) }
    : undefined;

  const handler = createApprovalHandler({
    harness: harness as never,
    sessions,
    hub,
    eventBus,
  });
  return { handler, sendMessage, publish, update, harness };
}

describe('createApprovalHandler — channel-agnostic approval feedback', () => {
  it('posts the reason to the originating channel for an unauthorized tap (any channel)', async () => {
    for (const channel of ['discord', 'slack', 'whatsapp', 'teams', 'matrix'] as const) {
      const { handler, sendMessage } = setup({ harnessOutcome: { status: 'not_authorized' }, channel });
      const outcome = await handler('s1', 'r1', true, `${channel}:9`);

      expect(outcome.status).toBe('not_authorized');
      expect(sendMessage).toHaveBeenCalledTimes(1);
      const [sentChannel, sessionId, message] = sendMessage.mock.calls[0]!;
      expect(sentChannel).toBe(channel);
      expect(sessionId).toBe('s1');
      expect(message.content).toMatch(/not an approver/i);
    }
  });

  it('skips the thread message on Telegram (its native alert already covers it)', async () => {
    const { handler, sendMessage } = setup({ harnessOutcome: { status: 'not_authorized' }, channel: 'telegram' });
    const outcome = await handler('s1', 'r1', true, 'telegram:9');

    expect(outcome.status).toBe('not_authorized');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('posts the matching reason for expired / already-resolved / not-found', async () => {
    for (const [status, re] of [
      ['expired', /expired/i],
      ['already_resolved', /already been decided/i],
      ['not_found', /no longer pending/i],
    ] as const) {
      const { handler, sendMessage } = setup({ harnessOutcome: { status }, channel: 'discord' });
      await handler('s1', 'r1', false, 'discord:9');
      expect(sendMessage.mock.calls[0]![2].content).toMatch(re);
    }
  });

  it('stays silent and publishes APPROVAL_DECIDED on a resolved tap', async () => {
    const { handler, sendMessage, publish } = setup({ harnessOutcome: { status: 'resolved' } });
    const outcome = await handler('s1', 'r1', true, 'discord:9');

    expect(outcome.status).toBe('resolved');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the session is gone (nothing to notify)', async () => {
    const { handler, sendMessage } = setup({
      harnessOutcome: { status: 'not_authorized' },
      sessionExists: false,
    });
    await expect(handler('s1', 'r1', true, 'discord:9')).resolves.toEqual({
      status: 'not_authorized',
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
