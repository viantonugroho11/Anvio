import type {
  AgentNotification,
  ApprovalRequestMessage,
  ApprovalResolveOutcome,
  ChannelType,
  InboundFile,
  OutboundAttachment,
  OutboundMessage,
  SessionStore,
} from '@anvio/core';
import { BaseChannelAdapter } from './base-channel-adapter.js';
import { stripMentionBeforeCommand } from './mentions.js';
import { ReconnectScheduler, RecentIds } from './reconnect.js';
import { ChannelSessionBridge } from './channel-session-bridge.js';
import {
  escapeText,
  markdownToMrkdwn,
  slackInboundContent,
  slackMessageBody,
  withFootnote,
  type SlackBlock,
  type SlackMessageAttachment,
} from './slack-format.js';

export interface SlackChannelOptions {
  botToken: string;
  appToken: string;
  sessionBridge: ChannelSessionBridge;
  sessions: SessionStore;
  defaultAgent?: string;
  /** Who locked the thread with `/1on1`, as `slack:<id>`. */
  threadOwner?: (threadId: string) => Promise<string | undefined>;
  onApproval?: (
    sessionId: string,
    requestId: string,
    approved: boolean,
    userId?: string,
  ) => Promise<ApprovalResolveOutcome>;
}

interface SlackTarget {
  channelId: string;
  threadTs?: string;
}

interface SlackSocketEnvelope {
  type: string;
  envelope_id?: string;
  payload?: {
    type?: string;
    event?: SlackMessageEvent;
    actions?: Array<{ action_id: string }>;
    channel?: { id: string };
    message?: { thread_ts?: string; ts?: string; text?: string; blocks?: Array<{ type?: string }> };
    user?: { id?: string };
  };
}

interface SlackMessageEvent {
  type: string;
  subtype?: string;
  channel: string;
  user?: string;
  text?: string;
  thread_ts?: string;
  ts?: string;
  bot_id?: string;
  channel_type?: string;
  blocks?: SlackBlock[];
  attachments?: SlackMessageAttachment[];
  files?: SlackFile[];
}

interface SlackFile {
  name?: string;
  mimetype?: string;
  size?: number;
  is_external?: boolean;
  url_private?: string;
  url_private_download?: string;
}

/** Subtypes that are still a person writing; the others are edits, joins and the like. */
const USER_SUBTYPES = new Set(['file_share', 'thread_broadcast']);
const MAX_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Facts for the harness engagement gate (ADR 0032): did this message mention the bot,
 * and did it mention anyone else? The adapter reports; the harness decides.
 */
export function detectSlackMentions(
  text: string,
  botUserId: string | undefined,
): { mentionedBot: boolean; mentionedOther: boolean } {
  // Without our own id we cannot tell the bot apart from other users; report nothing
  // rather than risk a bot mention being read as mention_other and disengaging.
  if (!botUserId) return { mentionedBot: false, mentionedOther: false };
  const ids = [...text.matchAll(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]);
  return {
    mentionedBot: ids.includes(botUserId),
    mentionedOther: ids.some((id) => id !== botUserId),
  };
}

const SLACK_API = 'https://slack.com/api';

function approvalResult(
  status: ApprovalResolveOutcome['status'],
  approved: boolean,
  user: string,
): string {
  switch (status) {
    case 'resolved':
      return approved ? `✅ Approved by <@${user}>` : `🚫 Rejected by <@${user}>`;
    case 'not_authorized':
      return '⛔ You are not an approver for this action.';
    case 'already_resolved':
      return '☑️ Already decided.';
    case 'expired':
      return '⏰ Expired.';
    default:
      return '⚠️ No longer pending.';
  }
}

function threadKey(channelId: string, threadTs?: string): string {
  return threadTs ? `channel:${channelId}:thread:${threadTs}` : `channel:${channelId}`;
}

function parseSlackTarget(session: {
  channelThread?: { threadId: string };
  metadata?: Record<string, unknown>;
}): SlackTarget | null {
  const meta = session.metadata?.slack as SlackTarget | undefined;
  if (meta?.channelId) return meta;

  const threadId = session.channelThread?.threadId;
  if (!threadId) return null;
  const threaded = threadId.match(/^channel:([^:]+):thread:(.+)$/);
  if (threaded) {
    return { channelId: threaded[1]!, threadTs: threaded[2] };
  }
  const plain = threadId.match(/^channel:(.+)$/);
  if (plain) return { channelId: plain[1]! };
  return null;
}

export class SlackChannel extends BaseChannelAdapter {
  readonly channelType: ChannelType = 'slack';
  private ws: WebSocket | null = null;
  private readonly reconnect = new ReconnectScheduler('Slack', () => this.connect());
  private readonly seenEnvelopes = new RecentIds();
  private botUserId: Promise<string | undefined> | null = null;
  private readonly userNames = new Map<string, string>();
  private readonly activities = new Map<string, string>();
  /** The last status call per session; the next one waits for it, so they arrive in order. */
  private readonly statusCalls = new Map<string, Promise<void>>();
  /** What one `markdown` block takes; the text alone could be 40,000. */
  protected readonly maxMessageLength = 12_000;
  protected readonly isLiveChatSurface = true;
  protected readonly supportsNativeTyping = true;
  /** Slack drops the status after two minutes without a message. */
  protected readonly typingRefreshMs = 90_000;

  constructor(private readonly options: SlackChannelOptions) {
    super();
  }

  private async slackApi<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await this.httpRequest(`${SLACK_API}/${method}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.botToken}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { ok: boolean; error?: string } & T;
    if (!json.ok) throw new Error(`Slack API ${method}: ${json.error ?? 'unknown'}`);
    return json;
  }

  async sendMessage(sessionId: string, message: OutboundMessage): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseSlackTarget(session);
    if (!target) return;

    const text = this.resolveOutboundText(sessionId, message);
    if (!text) return;

    // Slack had no chunking at all, so an over-limit reply threw and took the
    // whole run with it (issue #74).
    const chunks = this.chunkForDelivery(text);
    const footnote = await this.identityFootnote(target);
    for (const [index, chunk] of chunks.entries()) {
      const body = slackMessageBody(chunk);
      const isLast = index === chunks.length - 1;
      const { text: plain, blocks } = footnote && isLast ? withFootnote(body, footnote) : body;
      const message = { channel: target.channelId, thread_ts: target.threadTs, text: plain };
      try {
        await this.slackApi('chat.postMessage', { ...message, blocks });
      } catch (error) {
        // For example a table with too many columns. Plainer text beats no answer.
        if (!blocks || !/blocks/.test(String(error))) throw error;
        await this.slackApi('chat.postMessage', message);
      }
    }
  }

  /** Says whom the agent answers in this thread: everyone, or the owner of a `/1on1` lock. */
  private async identityFootnote(target: SlackTarget): Promise<string | undefined> {
    if (!target.threadTs) return undefined;
    try {
      const owner = await this.options.threadOwner?.(threadKey(target.channelId, target.threadTs));
      return owner
        ? `:lock: 1on1 with <@${owner.replace(/^slack:/, '')}>`
        : ':robot_face: Agent identity';
    } catch (error) {
      // Better no mark than a wrong one, and never a lost answer.
      console.warn('[Slack] thread owner lookup failed:', error);
      return undefined;
    }
  }

  async sendNotification(sessionId: string, notification: AgentNotification): Promise<void> {
    // The base class writes the title as `*title*`, which is italic in Markdown.
    await super.sendNotification(sessionId, { ...notification, title: `*${notification.title}*` });
  }

  async setTyping(sessionId: string, active: boolean): Promise<void> {
    if (!active) this.activities.delete(sessionId);
    await super.setTyping(sessionId, active);
    // A message clears the status, but a turn can end without one.
    if (!active) await this.updateStatus(sessionId, () => '');
  }

  setActivity(sessionId: string, activity: string | undefined): void {
    if (activity === this.activities.get(sessionId)) return;
    if (activity) this.activities.set(sessionId, activity);
    else this.activities.delete(sessionId);
    void this.sendTypingSignal(sessionId);
  }

  protected async sendTypingSignal(sessionId: string): Promise<void> {
    await this.updateStatus(
      sessionId,
      () => `is ${this.activities.get(sessionId) ?? 'thinking'}...`,
    );
  }

  /**
   * One call at a time per session. A slow one must not overwrite a newer status, and
   * those still waiting are dropped when another follows, which keeps a turn with many
   * quick tools from queueing up. The status is cosmetic, so a failure is only logged.
   */
  private async updateStatus(sessionId: string, status: () => string): Promise<void> {
    const previous = this.statusCalls.get(sessionId) ?? Promise.resolve();
    const call: Promise<void> = previous.then(async () => {
      if (this.statusCalls.get(sessionId) !== call) return;
      try {
        await this.setThreadStatus(sessionId, status());
      } catch (error) {
        console.warn('[Slack] status failed:', error instanceof Error ? error.message : error);
      }
    });
    this.statusCalls.set(sessionId, call);
    await call;
    if (this.statusCalls.get(sessionId) === call) this.statusCalls.delete(sessionId);
  }

  /** Slack shows a status only inside a thread, as "<app name> <status>". */
  private async setThreadStatus(sessionId: string, status: string): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    const target = session ? parseSlackTarget(session) : null;
    if (!target?.threadTs) return;
    await this.slackApi('assistant.threads.setStatus', {
      channel_id: target.channelId,
      thread_ts: target.threadTs,
      status,
      // Without its own text here, Slack rotates through generic ones.
      ...(status && { loading_messages: [status] }),
    });
  }

  /** Needs the `files:write` bot scope; without it Slack answers `missing_scope`. */
  async sendAttachment(sessionId: string, attachment: OutboundAttachment): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    const target = session ? parseSlackTarget(session) : null;
    if (!target) throw new Error(`No Slack channel for session ${sessionId}`);

    // This method takes form encoding only, unlike the JSON ones in slackApi.
    const ticketRes = await this.httpRequest(`${SLACK_API}/files.getUploadURLExternal`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.options.botToken}` },
      body: new URLSearchParams({
        filename: attachment.filename,
        length: String(attachment.data.byteLength),
      }),
    });
    const ticket = (await ticketRes.json()) as {
      ok: boolean;
      error?: string;
      upload_url?: string;
      file_id?: string;
    };
    if (!ticket.ok || !ticket.upload_url || !ticket.file_id) {
      throw new Error(`Slack API files.getUploadURLExternal: ${ticket.error ?? 'unknown'}`);
    }

    const upload = await this.httpRequest(ticket.upload_url, {
      method: 'POST',
      body: this.attachmentBlob(attachment),
    });
    if (!upload.ok) throw new Error(`Slack file upload: HTTP ${upload.status}`);

    // Until this call names a channel, the uploaded file stays private.
    await this.slackApi('files.completeUploadExternal', {
      files: [{ id: ticket.file_id, title: attachment.filename }],
      channel_id: target.channelId,
      thread_ts: target.threadTs,
      initial_comment: attachment.caption && markdownToMrkdwn(attachment.caption),
    });
  }

  protected async sendApprovalRequestWithActions(
    sessionId: string,
    request: ApprovalRequestMessage,
  ): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseSlackTarget(session);
    if (!target) return;

    await this.slackApi('chat.postMessage', {
      channel: target.channelId,
      thread_ts: target.threadTs,
      text: `⚠️ Approval required: *${request.toolName}*`,
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `⚠️ *Approval required*\nTool: \`${request.toolName}\`\n${escapeText(request.reason)}`,
          },
        },
        {
          type: 'actions',
          elements: [
            {
              type: 'button',
              text: { type: 'plain_text', text: 'Approve' },
              style: 'primary',
              action_id: `approve:${request.requestId}`,
            },
            {
              type: 'button',
              text: { type: 'plain_text', text: 'Reject' },
              style: 'danger',
              action_id: `reject:${request.requestId}`,
            },
          ],
        },
      ],
    });
  }

  async start(): Promise<void> {
    this.reconnect.begin();
    await this.connect();
  }

  async stop(): Promise<void> {
    this.reconnect.stop();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    this.releaseAllBuffers();
  }

  /**
   * Socket Mode needs a one-time WSS URL from `apps.connections.open`, requested
   * with the app-level token. The token used to be put straight into the socket
   * URL's query string, which Slack does not accept and which leaks the secret
   * into any proxy or access log on the path (audit CQ-008).
   */
  private async connect(): Promise<void> {
    const res = await this.httpRequest(`${SLACK_API}/apps.connections.open`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.appToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
    const body = (await res.json()) as { ok: boolean; url?: string; error?: string };
    if (!body.ok || !body.url) {
      throw new Error(`Slack apps.connections.open failed: ${body.error ?? res.status}`);
    }
    if (this.reconnect.isStopped) return;

    const ws = new WebSocket(body.url);
    this.ws = ws;
    ws.onmessage = (ev) =>
      this.runGuarded('socket message', () => this.handleSocketMessage(String(ev.data)));
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.reconnect.schedule('Socket Mode disconnected');
    };
    console.log('[Slack] Socket Mode connecting');
  }

  private async handleSocketMessage(raw: string): Promise<void> {
    const envelope = JSON.parse(raw) as SlackSocketEnvelope;

    if (envelope.type === 'hello') {
      this.reconnect.connected();
      return;
    }
    if (envelope.type === 'disconnect') {
      // Slack is about to rotate this socket; reconnect on close.
      return;
    }

    if (envelope.envelope_id) {
      this.ws?.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
      // Slack redelivers an envelope it thinks was not acknowledged (e.g. across
      // a reconnect); handling it twice would run the agent twice.
      if (!this.seenEnvelopes.add(envelope.envelope_id)) return;
    }

    // Button clicks have an envelope type of their own; as `events_api` they never arrive.
    if (envelope.type === 'interactive' && envelope.payload?.type === 'block_actions') {
      await this.handleBlockActions(envelope.payload);
      return;
    }

    if (envelope.type === 'events_api' && envelope.payload) {
      const event = envelope.payload.event;
      if (event?.type === 'message') {
        await this.handleMessage(event);
      }
    }
  }

  /** Bot's own Slack user id via auth.test, cached; undefined if the call fails. */
  private resolveBotUserId(): Promise<string | undefined> {
    this.botUserId ??= this.slackApi<{ ok: boolean; user_id?: string }>('auth.test', {})
      .then((res) => (res.ok ? res.user_id : undefined))
      .catch(() => undefined);
    return this.botUserId;
  }

  private async handleMessage(event: SlackMessageEvent): Promise<void> {
    if (event.subtype && !USER_SUBTYPES.has(event.subtype)) return;
    if (event.bot_id || !event.user) return;
    const text = event.text ?? '';
    const files = this.filesOf(event);

    const isDm = event.channel_type === 'im' || event.channel.startsWith('D');
    const botUserId = await this.resolveBotUserId();
    const mentions = detectSlackMentions(text, botUserId);
    const content = slackInboundContent(
      stripMentionBeforeCommand(text, botUserId && `<@${botUserId}(?:\\|[^>]*)?>`),
      event.blocks,
      event.attachments,
    );
    if (!content && files.length === 0) return;

    // Addressed to the bot in a channel: answer in a thread under that message. Other
    // channel messages share one session, so a busy channel does not create one each.
    const addressed = mentions.mentionedBot || content.startsWith('/');
    const threadTs = event.thread_ts ?? (!isDm && addressed ? event.ts : undefined);
    const topLevel = !isDm && !threadTs;
    const threadId = threadKey(event.channel, threadTs);
    const userId = `slack:${event.user}`;

    const session = await this.options.sessionBridge.resolveOrCreate(
      'slack',
      threadId,
      userId,
      this.options.defaultAgent,
    );

    if (!session.metadata?.slack) {
      await this.options.sessions.update(session.id, {
        metadata: {
          ...session.metadata,
          slack: { channelId: event.channel, threadTs },
        },
      });
    }

    const normalized = text.trim().toLowerCase();
    if (normalized === 'approve' || normalized === 'reject') {
      const pending = session.pendingApproval;
      if (pending && this.options.onApproval) {
        const approved = normalized === 'approve';
        // With the sender, or the approver policy is not applied at all.
        const outcome = await this.options.onApproval(session.id, pending.id, approved, userId);
        await this.slackApi('chat.postMessage', {
          channel: event.channel,
          thread_ts: threadTs,
          text: approvalResult(outcome.status, approved, event.user),
        });
        return;
      }
    }

    await this.dispatchInbound({
      sessionId: session.id,
      userId,
      content,
      channel: 'slack',
      channelThreadId: threadId,
      files,
      ...(isDm ? {} : { describeSender: () => this.describeUser(event.user!) }),
      metadata: { isDm, topLevel, ...mentions },
    });
  }

  /** The name needs the `users:read` bot scope; the mention works without it. */
  private async describeUser(id: string): Promise<string> {
    let name = this.userNames.get(id);
    if (!name) {
      try {
        // This method takes form encoding only, unlike the JSON ones in slackApi.
        const res = await this.httpRequest(`${SLACK_API}/users.info`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.options.botToken}` },
          body: new URLSearchParams({ user: id }),
        });
        const body = (await res.json()) as {
          ok: boolean;
          error?: string;
          user?: { name?: string; profile?: { display_name?: string; real_name?: string } };
        };
        if (!body.ok) throw new Error(body.error ?? 'unknown');
        const { name: handle, profile } = body.user ?? {};
        name = profile?.display_name || profile?.real_name || handle;
        if (name) this.userNames.set(id, name);
      } catch (error) {
        console.warn('[Slack] users.info failed:', error instanceof Error ? error.message : error);
      }
    }
    // The id comes first, so a long or misleading name cannot hide it.
    return name ? `<@${id}> ${name}` : `<@${id}>`;
  }

  private filesOf(event: SlackMessageEvent): InboundFile[] {
    return (event.files ?? []).map((file) => ({
      filename: file.name ?? 'file',
      load: () => this.download(file),
    }));
  }

  /** Needs the `files:read` bot scope. */
  private async download(file: SlackFile): Promise<Uint8Array> {
    const url = file.url_private_download ?? file.url_private;
    // A remote file's URL is chosen by another app; the bot token must not go there.
    if (!url || file.is_external || new URL(url).origin !== 'https://files.slack.com') {
      throw new Error('Slack does not host this file');
    }
    if ((file.size ?? 0) > MAX_FILE_BYTES) throw new Error('Slack file is over 20 MB');
    const res = await this.httpRequest(url, {
      headers: { Authorization: `Bearer ${this.options.botToken}` },
      redirect: 'manual',
    });
    // Without the scope, Slack answers with its sign-in page instead of the file.
    const isPage = res.headers.get('content-type')?.startsWith('text/html');
    if (!res.ok || (isPage && file.mimetype !== 'text/html')) {
      throw new Error(`Slack file download failed: HTTP ${res.status}; check the files:read scope`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  private async handleBlockActions(
    payload: NonNullable<SlackSocketEnvelope['payload']>,
  ): Promise<void> {
    const action = payload.actions?.[0];
    if (!action?.action_id || !this.options.onApproval) return;

    const [verb, requestId] = action.action_id.split(':');
    if (!requestId || (verb !== 'approve' && verb !== 'reject')) return;

    const channelId = payload.channel?.id;
    const user = payload.user?.id;
    // Without a user the approver policy could not be applied.
    if (!channelId || !user) return;

    const { message } = payload;
    const threadId = threadKey(channelId, message?.thread_ts);
    const session = await this.options.sessionBridge.resolveOrCreate('slack', threadId);
    const approved = verb === 'approve';
    const { status } = await this.options.onApproval(
      session.id,
      requestId,
      approved,
      `slack:${user}`,
    );
    const result = approvalResult(status, approved, user);

    // Someone else may still approve, so the buttons stay and only the clicker is told.
    if (status === 'not_authorized') {
      await this.slackApi('chat.postEphemeral', {
        channel: channelId,
        thread_ts: message?.thread_ts,
        user,
        text: result,
      });
      return;
    }
    if (!message?.ts) return;
    await this.slackApi('chat.update', {
      channel: channelId,
      ts: message.ts,
      text: `${message.text ?? ''}\n${result}`.trim(),
      blocks: [
        ...(message.blocks ?? []).filter((block) => block.type !== 'actions'),
        { type: 'context', elements: [{ type: 'mrkdwn', text: result }] },
      ],
    });
  }
}
