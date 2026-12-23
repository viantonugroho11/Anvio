import type {
  ApprovalRequestMessage,
  ChannelType,
  OutboundAttachment,
  OutboundMessage,
  SessionStore,
} from '@anvio/core';
import { timingSafeEqual } from 'node:crypto';
import { BaseChannelAdapter } from './base-channel-adapter.js';
import { ChannelSessionBridge } from './channel-session-bridge.js';

export interface WhatsAppChannelOptions {
  accessToken: string;
  phoneNumberId: string;
  verifyToken: string;
  sessionBridge: ChannelSessionBridge;
  sessions: SessionStore;
  defaultAgent?: string;
  onApproval?: (
    sessionId: string,
    requestId: string,
    approved: boolean,
    userId?: string,
  ) => Promise<import('@anvio/core').ApprovalResolveOutcome>;
}

interface WhatsAppTarget {
  waId: string;
}

interface WhatsAppWebhookBody {
  object?: string;
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: Array<WhatsAppInboundMessage>;
        contacts?: Array<{ wa_id: string }>;
      };
    }>;
  }>;
}

interface WhatsAppInboundMessage {
  /** Needed to reference this message when showing a typing indicator. */
  id?: string;
  from: string;
  type: string;
  text?: { body: string };
  interactive?: {
    type: string;
    button_reply?: { id: string; title: string };
  };
}

const GRAPH_API = 'https://graph.facebook.com/v21.0';

function threadKey(waId: string): string {
  return `phone:${waId}`;
}

function parseWhatsAppTarget(session: {
  channelThread?: { threadId: string };
  metadata?: Record<string, unknown>;
}): WhatsAppTarget | null {
  const meta = session.metadata?.whatsapp as WhatsAppTarget | undefined;
  if (meta?.waId) return meta;

  const threadId = session.channelThread?.threadId;
  if (!threadId) return null;
  const match = threadId.match(/^phone:(.+)$/);
  return match ? { waId: match[1]! } : null;
}

/**
 * WhatsApp takes a fixed list of media types. Other text formats (Markdown, CSV,
 * JSON, YAML) go out as `text/plain` and keep their file name.
 */
function whatsAppMedia(mimeType: string): { kind: 'image' | 'audio' | 'document'; mimeType: string } {
  if (mimeType === 'image/png' || mimeType === 'image/jpeg') return { kind: 'image', mimeType };
  if (mimeType === 'audio/mpeg' || mimeType === 'audio/ogg') return { kind: 'audio', mimeType };
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/yaml'
  ) {
    return { kind: 'document', mimeType: 'text/plain' };
  }
  return { kind: 'document', mimeType };
}

export class WhatsAppChannel extends BaseChannelAdapter {
  readonly channelType: ChannelType = 'whatsapp';
  /** WhatsApp Cloud API caps a text body at 4096 characters. */
  protected readonly maxMessageLength = 4096;
  protected readonly isLiveChatSurface = true;
  protected readonly supportsNativeTyping = true;
  /**
   * One-shot: WhatsApp holds the indicator for up to 25s and dismisses it as
   * soon as the reply lands, so there is nothing to keep alive.
   */
  protected readonly typingRefreshMs = 0;

  constructor(private readonly options: WhatsAppChannelOptions) {
    super();
  }

  private async graphApi(body: Record<string, unknown>): Promise<void> {
    const res = await this.httpRequest(`${GRAPH_API}/${this.options.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`WhatsApp API: ${res.status} ${err}`);
    }
  }

  async sendMessage(sessionId: string, message: OutboundMessage): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseWhatsAppTarget(session);
    if (!target) return;

    const text = this.resolveOutboundText(sessionId, message);
    if (!text) return;

    for (const chunk of this.chunkForDelivery(text)) {
      await this.graphApi({
        messaging_product: 'whatsapp',
        to: target.waId,
        type: 'text',
        text: { body: chunk },
      });
    }
  }

  /**
   * Unlike every other channel here, WhatsApp will not show a bare "typing"
   * state: the call marks a specific inbound message as read and attaches the
   * indicator to it. Without a stored inbound id there is nothing to attach
   * to, so the signal is skipped rather than faked.
   */
  protected async sendTypingSignal(sessionId: string): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    const meta = session?.metadata?.whatsapp as
      | { lastInboundMessageId?: string }
      | undefined;
    if (!meta?.lastInboundMessageId) return;

    await this.graphApi({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: meta.lastInboundMessageId,
      typing_indicator: { type: 'text' },
    });
  }

  async sendAttachment(sessionId: string, attachment: OutboundAttachment): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    const target = session ? parseWhatsAppTarget(session) : null;
    if (!target) throw new Error(`No WhatsApp number for session ${sessionId}`);

    const { kind, mimeType } = whatsAppMedia(attachment.mimeType);
    const form = new FormData();
    form.set('messaging_product', 'whatsapp');
    form.set('type', mimeType);
    form.set('file', this.attachmentBlob(attachment, mimeType), attachment.filename);

    const res = await this.httpRequest(`${GRAPH_API}/${this.options.phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.options.accessToken}` },
      body: form,
    });
    if (!res.ok) throw new Error(`WhatsApp media upload: ${res.status} ${await res.text()}`);
    const { id } = (await res.json()) as { id?: string };
    if (!id) throw new Error('WhatsApp media upload returned no id');

    const { caption, filename } = attachment;
    await this.graphApi({
      messaging_product: 'whatsapp',
      to: target.waId,
      type: kind,
      [kind]: {
        id,
        ...(kind === 'document' ? { filename } : {}),
        ...(caption && kind !== 'audio' ? { caption } : {}),
      },
    });
    // Audio messages have no caption field.
    if (caption && kind === 'audio') {
      await this.graphApi({
        messaging_product: 'whatsapp',
        to: target.waId,
        type: 'text',
        text: { body: caption },
      });
    }
  }

  protected async sendApprovalRequestWithActions(
    sessionId: string,
    request: ApprovalRequestMessage,
  ): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseWhatsAppTarget(session);
    if (!target) return;

    await this.graphApi({
      messaging_product: 'whatsapp',
      to: target.waId,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: {
          text: `⚠️ Approval required\nTool: ${request.toolName}\n${request.reason}`,
        },
        action: {
          buttons: [
            {
              type: 'reply',
              reply: { id: `approve:${request.requestId}`, title: 'Approve' },
            },
            {
              type: 'reply',
              reply: { id: `reject:${request.requestId}`, title: 'Reject' },
            },
          ],
        },
      },
    });
  }

  /**
   * Meta webhook verification (GET). Returns the challenge string, or null.
   *
   * Fails closed on an unconfigured token. A plain `===` against an empty
   * `verifyToken` would have matched an empty `hub.verify_token` and handed back
   * the challenge — so removing the old `'anvio-verify'` default without this
   * guard would have replaced a known-secret hole with a no-secret one.
   */
  verifyWebhook(query: Record<string, string | undefined>): string | null {
    const expected = this.options.verifyToken;
    const presented = query['hub.verify_token'];
    if (!expected || !presented) return null;
    if (query['hub.mode'] !== 'subscribe' || !query['hub.challenge']) return null;

    const left = Buffer.from(expected, 'utf8');
    const right = Buffer.from(presented, 'utf8');
    // `timingSafeEqual` throws on a length mismatch, so length is checked first.
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

    return query['hub.challenge'];
  }

  /** Process inbound webhook payload (POST). */
  async handleWebhook(body: unknown): Promise<void> {
    const payload = body as WhatsAppWebhookBody;
    if (payload.object !== 'whatsapp_business_account') return;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const msg of change.value?.messages ?? []) {
          await this.handleInboundMessage(msg);
        }
      }
    }
  }

  async start(): Promise<void> {
    console.log('[WhatsApp] Webhook mode — mount POST /channels/whatsapp/webhook on API');
  }

  async stop(): Promise<void> {
    this.releaseAllBuffers();
  }

  private async handleInboundMessage(msg: WhatsAppInboundMessage): Promise<void> {
    const waId = msg.from;
    const threadId = threadKey(waId);
    const userId = `whatsapp:${waId}`;

    if (msg.type === 'interactive' && msg.interactive?.button_reply) {
      const { id } = msg.interactive.button_reply;
      const [action, requestId] = id.split(':');
      if (requestId && this.options.onApproval) {
        const session = await this.options.sessionBridge.resolveOrCreate(
          'whatsapp',
          threadId,
          userId,
        );
        await this.options.onApproval(session.id, requestId, action === 'approve', userId);
      }
      return;
    }

    if (msg.type !== 'text' || !msg.text?.body) return;

    const session = await this.options.sessionBridge.resolveOrCreate(
      'whatsapp',
      threadId,
      userId,
      this.options.defaultAgent,
    );

    // The typing indicator has to reference the message it is replying to,
    // so the inbound id is kept on the session for `sendTypingSignal`.
    await this.options.sessions.update(session.id, {
      metadata: {
        ...session.metadata,
        whatsapp: { waId, lastInboundMessageId: msg.id },
      },
    });

    const normalized = msg.text.body.trim().toLowerCase();
    if (normalized === 'approve' || normalized === 'reject') {
      const pending = session.pendingApproval;
      if (pending && this.options.onApproval) {
        await this.options.onApproval(session.id, pending.id, normalized === 'approve');
        return;
      }
    }

    await this.dispatchInbound({
      sessionId: session.id,
      userId,
      content: msg.text.body,
      channel: 'whatsapp',
      channelThreadId: threadId,
    });
  }
}

