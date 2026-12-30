import { randomUUID } from 'node:crypto';
import { isInlineApprovalPending, SEND_FILE_TOOL } from '@anvio/core';
import type {
  BuiltinToolCall,
  BuiltinToolResult,
  ChannelHubPort,
  ChannelType,
  HarnessDefaults,
  HarnessGatewayPort,
  HarnessOutputPort,
  InboundEnvelope,
  InboundGateResult,
  SessionStore,
  SoulPolicy,
} from '@anvio/core';
import { ApprovalGate } from './approval-gate.js';
import { resolveChannelProfile } from './config-loader.js';
import { evaluateEngagement, MemoryEngagementStore, type EngagementStore } from './engagement.js';
import { formatForChannel } from './format/index.js';
import {
  canAccessRestrictedZone,
  isUserBlocked,
  resolveTrustTier,
} from './policy-enforcer.js';
import {
  createHarnessOutputPort,
  createHarnessToolHandlers,
  type OutputPortDeps,
} from './output-port.js';
import { isAuthorizedApprover, resolveApproversForSummary } from './approver-matcher.js';
import { SessionResumeTracker } from './session-resume.js';
import type { HarnessChannelProfile } from '@anvio/core';
import type { ConnectionBroker } from './connect/broker.js';

export interface HarnessGatewayOptions {
  defaults: HarnessDefaults;
  profiles: HarnessChannelProfile[];
  policy: SoulPolicy;
  channelHub: ChannelHubPort;
  sessions: SessionStore;
  engagementStore?: EngagementStore;
  connectBroker?: ConnectionBroker;
  /** Root for files sent with `anvio_channel__send_file`. */
  workspaceRoot?: string;
  onApprovalTimedOut?: (sessionId: string, requestId: string) => void | Promise<void>;
}

export class HarnessGateway implements HarnessGatewayPort {
  readonly enabled: boolean;
  readonly defaults: HarnessDefaults;
  readonly policy: SoulPolicy;

  private readonly profiles: HarnessChannelProfile[];
  private readonly channelHub: ChannelHubPort;
  private readonly sessions: SessionStore;
  private readonly engagementStore: EngagementStore;
  private readonly approvalGate: ApprovalGate;
  private readonly resumeTracker: SessionResumeTracker;
  /** Texts sent with `anvio_channel__reply` in the current turn, per session. */
  private readonly replies = new Map<string, string[]>();
  readonly connectBroker?: ConnectionBroker;
  private readonly workspaceRoot?: string;

  constructor(options: HarnessGatewayOptions) {
    this.enabled = options.defaults.enabled;
    this.defaults = options.defaults;
    this.policy = options.policy;
    this.profiles = options.profiles;
    this.channelHub = options.channelHub;
    this.sessions = options.sessions;
    this.engagementStore = options.engagementStore ?? new MemoryEngagementStore();
    this.resumeTracker = new SessionResumeTracker(options.sessions, options.defaults.idleMinutes);
    this.connectBroker = options.connectBroker;
    this.workspaceRoot = options.workspaceRoot;

    this.approvalGate = new ApprovalGate({
      channelHub: this.channelHub,
      getApprovers: () => this.policy.approvers,
      approvalTimeoutSeconds: () => this.policy.approvalTimeoutSeconds,
      onTimedOut: options.onApprovalTimedOut,
    });
  }

  async handleInbound(envelope: InboundEnvelope): Promise<InboundGateResult> {
    if (!this.enabled) {
      return { decision: 'allow', envelope, sessionId: envelope.sessionId };
    }

    if (isUserBlocked(this.policy, envelope.channel, envelope.userId)) {
      debugDrop(envelope, 'blocked_user');
      return { decision: 'drop', reason: 'blocked_user', envelope };
    }

    const profile = resolveChannelProfile(this.profiles, envelope.channel);
    const zoneId = envelope.zoneId ?? envelope.threadId;
    const trustTier = envelope.trustTier ?? resolveTrustTier(this.policy, envelope.channel, zoneId);
    const isDm = envelope.metadata?.isDm === true;

    const allowed = canAccessRestrictedZone(
      this.policy,
      envelope.channel,
      envelope.userId,
      trustTier,
      profile.dmPolicy,
      isDm,
    );
    if (!allowed) {
      debugDrop(envelope, 'restricted_zone', { trustTier, dmPolicy: profile.dmPolicy, isDm });
      return { decision: 'drop', reason: 'restricted_zone', envelope };
    }

    // Channel messages outside any thread share one id, so an earlier mention there
    // must not make the bot answer everything that follows.
    const topLevel = envelope.metadata?.topLevel === true;
    const currentEngagement = topLevel
      ? null
      : await this.engagementStore.get(envelope.channel, envelope.threadId);
    const engaged = evaluateEngagement(profile, currentEngagement, {
      mentionedBot: envelope.mentionedBot,
      mentionedOther: envelope.mentionedOther,
      senderId: envelope.userId,
    });

    // /1on1 and /mention-only own the state of their threads; traffic must not rewrite it.
    if (!topLevel && !currentEngagement?.owner && !currentEngagement?.mentionOnly) {
      await this.engagementStore.set({
        channel: envelope.channel,
        threadId: envelope.threadId,
        engaged,
        updatedAt: new Date().toISOString(),
      });
    }

    if (!engaged && (profile.engageOn !== 'always' || currentEngagement?.mentionOnly)) {
      debugDrop(envelope, 'not_engaged', {
        engageOn: profile.engageOn,
        mentionedBot: envelope.mentionedBot,
      });
      return { decision: 'disengage', reason: 'not_engaged', envelope };
    }

    if (envelope.sessionId) {
      await this.resumeTracker.recordActivity(envelope.sessionId);
    }

    return { decision: 'allow', envelope, sessionId: envelope.sessionId };
  }

  /**
   * `/1on1` lock: pass a userId to lock the thread to that user, or null to release it.
   * Returns the previous owner so callers can refuse a takeover.
   */
  async setThreadOwner(
    channel: ChannelType,
    threadId: string,
    userId: string | null,
  ): Promise<{ previousOwner?: string }> {
    const current = await this.engagementStore.get(channel, threadId);
    const now = new Date().toISOString();
    await this.engagementStore.set({
      channel,
      threadId,
      engaged: userId != null ? true : (current?.engaged ?? false),
      updatedAt: now,
      owner: userId != null ? { userId, since: now } : undefined,
      mentionOnly: current?.mentionOnly,
    });
    return { previousOwner: current?.owner?.userId };
  }

  async getThreadOwner(channel: ChannelType, threadId: string): Promise<string | undefined> {
    return (await this.engagementStore.get(channel, threadId))?.owner?.userId;
  }

  /** `/mention-only`: while on, a message in this thread needs a mention to be answered. */
  async setMentionOnly(channel: ChannelType, threadId: string, enabled: boolean): Promise<void> {
    const current = await this.engagementStore.get(channel, threadId);
    await this.engagementStore.set({
      channel,
      threadId,
      engaged: true,
      updatedAt: new Date().toISOString(),
      owner: current?.owner,
      mentionOnly: enabled || undefined,
    });
  }

  async getMentionOnly(channel: ChannelType, threadId: string): Promise<boolean> {
    return (await this.engagementStore.get(channel, threadId))?.mentionOnly === true;
  }

  shouldSuppressRawOutput(channel: ChannelType): boolean {
    if (!this.enabled || !this.defaults.suppressRawOutput) return false;
    return !['cli', 'rest', 'web-chat'].includes(channel);
  }

  resetReplyTracking(sessionId: string): void {
    this.replies.delete(sessionId);
  }

  /** What the user was sent this turn, redacted like the message itself. */
  deliveredReplies(sessionId: string): string[] {
    return this.replies.get(sessionId) ?? [];
  }

  private outputPortDeps(): OutputPortDeps {
    return {
      channelHub: this.channelHub,
      policy: () => this.policy,
      approvalGate: this.approvalGate,
      redact: (text) => this.redact(text),
      workspaceRoot: this.workspaceRoot,
    };
  }

  createOutputPort(sessionId: string, channel: ChannelType): HarnessOutputPort {
    return createHarnessOutputPort(sessionId, channel, this.outputPortDeps());
  }

  /** Channel-agnostic harness tools (reply, request_approval, …) for agent runtime. */
  async callChannelTool(
    call: BuiltinToolCall,
    ctx: { sessionId: string; channel: ChannelType; userId?: string },
  ): Promise<BuiltinToolResult> {
    if (!this.enabled) {
      return { name: call.name, output: null, status: 'skipped', error: 'Harness disabled' };
    }

    if (call.name === 'anvio_channel__request_approval') {
      const summary = String(call.arguments.summary ?? '');
      const requestId = await this.approvalGate.requestApproval(
        ctx.sessionId,
        ctx.channel,
        summary,
        call.name,
      );

      const timeoutSec = this.policy.approvalTimeoutSeconds;
      const expiresAt = new Date(
        Date.now() + (timeoutSec > 0 ? timeoutSec * 1000 : 86_400_000),
      );

      await this.sessions.update(ctx.sessionId, {
        pendingApproval: {
          id: requestId,
          toolName: call.name,
          input: call.arguments,
          reason: summary,
          expiresAt,
        },
        status: 'awaiting_approval',
      });

      return {
        name: call.name,
        output: {
          requestId,
          channel: ctx.channel,
          message: 'Approval request sent to channel. Await human decision.',
        },
        status: 'pending_approval',
        approvalRequestId: requestId,
      };
    }

    const handlers = createHarnessToolHandlers(ctx.sessionId, ctx.channel, this.outputPortDeps());
    const handler = handlers[call.name];
    if (!handler) {
      return { name: call.name, output: null, status: 'skipped', error: 'Unknown channel tool' };
    }

    try {
      const output = await handler(call.arguments);
      if (call.name === 'anvio_channel__reply') {
        const text = this.redact(String(call.arguments.text ?? ''));
        this.replies.set(ctx.sessionId, [...this.deliveredReplies(ctx.sessionId), text]);
      }
      return { name: call.name, output, status: 'completed' };
    } catch (error) {
      return {
        name: call.name,
        output: null,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Register an approval a runtime raised on its own (an `approval_required`
   * stream event) so it lands on the channel with native Approve/Reject
   * controls and resolves through the same approver policy and timeout as
   * tool-initiated ones. The runtime's request id is reused verbatim —
   * `resolve` and `session.pendingApproval.id` must agree (issue #68).
   */
  async registerRuntimeApproval(
    sessionId: string,
    channel: ChannelType,
    request: { requestId: string; toolName: string; reason: string },
  ): Promise<void> {
    await this.approvalGate.requestApproval(
      sessionId,
      channel,
      request.reason,
      request.toolName,
      request.requestId,
    );
  }

  /**
   * Ask for approval and block until a human answers (or the policy timeout
   * fires). Used by runtimes that gate their own tool execution and keep
   * the call open rather than checkpointing the turn — see
   * `RuntimeApprovalPort` and issue #69.
   *
   * `inlineApprovalRequestId` marks the session so the APPROVAL_DECIDED
   * consumer does not also re-dispatch the run: the original turn is still
   * alive and about to continue on its own.
   */
  async requestApprovalAndWait(
    sessionId: string,
    channel: ChannelType,
    summary: string,
    toolName: string,
    input: Record<string, unknown> = {},
    note?: string,
  ): Promise<boolean> {
    // No one can approve this → posting an inline button would just hang the
    // run until timeout (fail closed, silently). Tell the channel why and deny
    // immediately instead, so the user can configure an approver. See #69.
    if (resolveApproversForSummary(this.policy.approvers, channel, summary).length === 0) {
      // Pass channel-native markdown, not formatForChannel() HTML: the Telegram
      // adapter sends with parse_mode Markdown, so HTML tags would show raw.
      await this.channelHub.sendMessage(channel, sessionId, {
        sessionId,
        type: 'message',
        content:
          `⚠️ \`${toolName}\` needs approval, but no approver is set up — so it can't be granted and is denied for now.\n\n` +
          `To allow approvals, add an "Approvers" section to the agent's soul (e.g. \`telegram:YOUR_ID: anything ; catchall\`) ` +
          `and point \`spec.defaultSoul\` at that soul.`,
      });
      return false;
    }

    // Mint the id up front and persist the awaiting state BEFORE the
    // prompt reaches the channel: a human who answers instantly would
    // otherwise race the write, and the session would be left marked
    // awaiting_approval after the decision had already cleared it.
    const requestId = randomUUID();
    const timeoutSec = this.policy.approvalTimeoutSeconds;
    const stored = await this.sessions.get(sessionId);
    await this.sessions.update(sessionId, {
      status: 'awaiting_approval',
      pendingApproval: {
        id: requestId,
        toolName,
        input,
        reason: summary,
        expiresAt: new Date(Date.now() + (timeoutSec > 0 ? timeoutSec * 1000 : 86_400_000)),
      },
      metadata: { ...stored?.metadata, inlineApprovalRequestId: requestId },
    });

    await this.approvalGate.requestApproval(
      sessionId,
      channel,
      summary,
      toolName,
      requestId,
      note,
    );

    const approved = await this.approvalGate.waitFor(requestId);

    // `inlineApprovalRequestId` stays: the APPROVAL_DECIDED consumer reads it
    // concurrently, and clearing it here made that consumer run the turn again.
    await this.sessions.update(sessionId, { status: 'calling_model', pendingApproval: undefined });

    return approved;
  }

  listChannelTools(): string[] {
    if (!this.enabled) return [];
    return [
      'anvio_channel__reply',
      'anvio_channel__edit',
      'anvio_channel__set_status',
      SEND_FILE_TOOL,
      'anvio_channel__request_approval',
    ];
  }

  async authorizeApproval(sessionId: string, requestId: string, userId: string): Promise<import('@anvio/core').ApprovalResolveOutcome> {
    void sessionId;
    return this.approvalGate.resolve(requestId, userId, true);
  }

  async resolveApproval(
    sessionId: string,
    requestId: string,
    userId: string,
    approved: boolean,
  ): Promise<import('@anvio/core').ApprovalResolveOutcome> {
    const stored = await this.sessions.get(sessionId);
    const outcome = this.approvalGate.resolve(requestId, userId, approved);
    if (outcome.status !== 'resolved') {
      if (outcome.status === 'not_authorized') {
        console.warn(
          `[harness] Unauthorized approval attempt: user=${userId} request=${requestId} session=${sessionId}`,
        );
      }
      return outcome;
    }

    if (stored?.metadata?.inlineApprovalRequestId !== requestId) {
      await this.sessions.update(sessionId, { pendingApproval: undefined });
    }
    return outcome;
  }

  async rehydrateApprovals(): Promise<void> {
    const sessions = await this.sessions.list();
    const records: import('./approval-gate.js').PendingApprovalRecord[] = [];
    for (const session of sessions) {
      if (!session.pendingApproval) continue;
      // Nothing waits for an inline approval of an earlier process; restoring it
      // would offer buttons that do nothing. The worker fails that turn visibly.
      if (isInlineApprovalPending(session)) continue;
      records.push({
        requestId: session.pendingApproval.id,
        sessionId: session.id,
        channel: session.channel as ChannelType,
        summary: session.pendingApproval.reason ?? '',
        expiresAt: session.pendingApproval.expiresAt,
      });
    }
    if (records.length > 0) {
      this.approvalGate.rehydrate(records);
      console.info(`[harness] Rehydrated ${records.length} pending approval(s)`);
    }
  }

  formatOutbound(channel: ChannelType, markdown: string): string {
    return formatForChannel(channel, this.redact(markdown));
  }

  redact(text: string): string {
    let out = text;
    for (const pattern of this.policy.redactPatterns) {
      try {
        out = out.replace(new RegExp(pattern, 'gi'), '[REDACTED]');
      } catch {
        // skip invalid regex
      }
    }
    return out;
  }

  async recordSessionActivity(sessionId: string): Promise<void> {
    await this.resumeTracker.recordActivity(sessionId);
  }

  async isSessionIdle(sessionId: string, now?: Date): Promise<boolean> {
    return this.resumeTracker.isIdle(sessionId, now);
  }

  authorizeApprover(channel: ChannelType, summary: string, userId: string): boolean {
    return isAuthorizedApprover(this.policy.approvers, channel, summary, userId);
  }
}

export function createHarnessGateway(options: HarnessGatewayOptions): HarnessGateway {
  return new HarnessGateway(options);
}

/**
 * Emit a single line for a dropped inbound. Silent drops behind a "healthy"
 * channel status were the worst possible failure mode on the Telegram path
 * (issues #51 and #52) — every user who hit them assumed the token, the
 * network, or the bot config was wrong and lost hours before finding the
 * decision inside this gate. Gated by ANVIO_HARNESS_DEBUG to keep the
 * default log quiet.
 */
function debugDrop(
  envelope: InboundEnvelope,
  reason: string,
  extra?: Record<string, unknown>,
): void {
  if (!process.env.ANVIO_HARNESS_DEBUG) return;
  const detail = extra ? ` ${JSON.stringify(extra)}` : '';
  console.warn(
    `[harness] drop ${reason} channel=${envelope.channel} thread=${envelope.threadId} user=${envelope.userId}${detail}`,
  );
}
