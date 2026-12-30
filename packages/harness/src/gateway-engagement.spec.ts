import { describe, expect, it } from 'vitest';
import type { ChannelHubPort, SessionStore } from '@anvio/core';
import { harnessChannelProfileSchema, harnessDefaultsSchema, parseSoulPolicy } from '@anvio/core';
import { MemoryEngagementStore } from './engagement.js';
import { createHarnessGateway } from './gateway.js';

function gateway(engageOn: 'mention' | 'always' = 'mention') {
  return createHarnessGateway({
    defaults: harnessDefaultsSchema.parse({ enabled: true }),
    profiles: [
      harnessChannelProfileSchema.parse({
        name: 'team',
        channels: ['slack'],
        engageOn,
        disengageOn: 'mention_other',
      }),
    ],
    policy: parseSoulPolicy({}),
    channelHub: {} as ChannelHubPort,
    sessions: {} as SessionStore,
    engagementStore: new MemoryEngagementStore(),
  });
}

const msg = (userId: string, extra: {
    mentionedBot?: boolean;
    mentionedOther?: boolean;
    metadata?: Record<string, unknown>;
  } = {}) => ({
  channel: 'slack' as const,
  threadId: 't1',
  userId,
  content: 'hi',
  trustTier: 'allowed' as const,
  ...extra,
});

describe('HarnessGateway /1on1 lock', () => {
  it('only the owner gets through while locked, and unlock restores normal rules', async () => {
    const gw = gateway();
    expect((await gw.handleInbound(msg('U1', { mentionedBot: true }))).decision).toBe('allow');

    expect(await gw.setThreadOwner('slack', 't1', 'U1')).toEqual({ previousOwner: undefined });
    expect((await gw.handleInbound(msg('U2', { mentionedBot: true }))).decision).toBe('disengage');
    expect((await gw.handleInbound(msg('U1', { mentionedOther: true }))).decision).toBe('allow');
    expect(await gw.getThreadOwner('slack', 't1')).toBe('U1');

    await gw.setThreadOwner('slack', 't1', null);
    expect(await gw.getThreadOwner('slack', 't1')).toBeUndefined();
    expect((await gw.handleInbound(msg('U2', { mentionedBot: true }))).decision).toBe('allow');
  });
});

describe('HarnessGateway mention-only threads', () => {
  it.each(['mention', 'always'] as const)(
    'answers only messages that mention the bot (engageOn: %s)',
    async (engageOn) => {
      const gw = gateway(engageOn);
      await gw.handleInbound(msg('U1', { mentionedBot: true }));
      expect((await gw.handleInbound(msg('U1'))).decision).toBe('allow');

      await gw.setMentionOnly('slack', 't1', true);
      expect(await gw.getMentionOnly('slack', 't1')).toBe(true);
      expect((await gw.handleInbound(msg('U1'))).decision).toBe('disengage');
      expect((await gw.handleInbound(msg('U1', { mentionedBot: true }))).decision).toBe('allow');
      // One mention gets one answer; it does not engage the thread again.
      expect((await gw.handleInbound(msg('U1'))).decision).toBe('disengage');

      await gw.setMentionOnly('slack', 't1', false);
      expect((await gw.handleInbound(msg('U1'))).decision).toBe('allow');
    },
  );

  it('works together with /1on1 and survives its release', async () => {
    const gw = gateway();
    await gw.setMentionOnly('slack', 't1', true);
    await gw.setThreadOwner('slack', 't1', 'U1');
    expect((await gw.handleInbound(msg('U1'))).decision).toBe('disengage');
    expect((await gw.handleInbound(msg('U2', { mentionedBot: true }))).decision).toBe('disengage');
    expect((await gw.handleInbound(msg('U1', { mentionedBot: true }))).decision).toBe('allow');

    await gw.setThreadOwner('slack', 't1', null);
    expect(await gw.getMentionOnly('slack', 't1')).toBe(true);
  });

  it('keeps the /1on1 owner when it is switched', async () => {
    const gw = gateway();
    await gw.setThreadOwner('slack', 't1', 'U1');
    await gw.setMentionOnly('slack', 't1', true);
    expect(await gw.getThreadOwner('slack', 't1')).toBe('U1');
  });
});

describe('HarnessGateway top-level channel messages', () => {
  const topLevel = { metadata: { topLevel: true } };

  it('are not answered because of an earlier mention', async () => {
    const gw = gateway();
    await gw.handleInbound(msg('U1', { mentionedBot: true }));
    expect((await gw.handleInbound(msg('U1', topLevel))).decision).toBe('disengage');
    expect((await gw.handleInbound(msg('U1'))).decision).toBe('allow');
  });

  it('are answered when the profile engages on every message', async () => {
    expect((await gateway('always').handleInbound(msg('U1', topLevel))).decision).toBe('allow');
  });
});
