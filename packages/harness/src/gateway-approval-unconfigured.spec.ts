import { describe, expect, it, vi } from 'vitest';
import type { ChannelHubPort, SessionStore } from '@anvio/core';
import { harnessDefaultsSchema, parseSoulPolicy } from '@anvio/core';
import { createHarnessGateway } from './gateway.js';

function makeGateway(approvers: unknown[], approvalTimeoutSeconds = 0) {
  const sendMessage = vi.fn(
    async (_channel: string, _sessionId: string, _message: { content: string }) => {},
  );
  const sendApprovalRequest = vi.fn(async () => {});
  const update = vi.fn(async () => {});
  const channelHub = { sendMessage, sendApprovalRequest } as unknown as ChannelHubPort;
  const sessions = { get: async () => undefined, update } as unknown as SessionStore;

  const gw = createHarnessGateway({
    defaults: harnessDefaultsSchema.parse({ enabled: true }),
    profiles: [],
    policy: parseSoulPolicy({ approvers, approvalTimeoutSeconds } as never),
    channelHub,
    sessions,
    engagementStore: undefined,
  });
  return { gw, sendMessage, sendApprovalRequest, update };
}

describe('requestApprovalAndWait with no configured approver', () => {
  it('denies immediately and tells the channel instead of hanging on a dead button', async () => {
    const { gw, sendMessage, sendApprovalRequest, update } = makeGateway([]);

    const approved = await gw.requestApprovalAndWait('s1', 'telegram', 'Run Skill', 'Skill');

    expect(approved).toBe(false);
    expect(sendApprovalRequest).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [, sessionId, message] = sendMessage.mock.calls[0]!;
    expect(sessionId).toBe('s1');
    expect(message.content).toMatch(/no approver/i);
    // Channel-native markdown, not formatForChannel() HTML (Telegram sends with
    // parse_mode Markdown, so HTML tags would render raw).
    expect(message.content).not.toContain('<code>');
  });

  it('posts the inline button (not the deny message) when an eligible approver exists', async () => {
    // 1s timeout so the wait settles to false instead of hanging the test.
    const { gw, sendMessage, sendApprovalRequest } = makeGateway(
      [{ channel: '*', userId: 'telegram:1', scope: '', catchall: true }],
      1,
    );

    const approved = await gw.requestApprovalAndWait('s1', 'telegram', 'Run Skill', 'Skill');

    expect(approved).toBe(false); // timed out, nobody tapped
    expect(sendMessage).not.toHaveBeenCalled(); // deny path NOT taken
    expect(sendApprovalRequest).toHaveBeenCalledTimes(1); // real button posted
  });
});
