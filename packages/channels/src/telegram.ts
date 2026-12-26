import type {
  ApprovalRequestMessage,
  ChannelType,
  InboundFile,
  MessageAction,
  OutboundAttachment,
  OutboundMessage,
  SessionStore,
  SlashCommandRegistry,
} from '@anvio/core';
import type { ChannelVoiceOptions, VoicePipeline } from '@anvio/voice';
import { isChannelVoiceEnabled, transcribeInboundAudio, voiceInboundContent } from '@anvio/voice';
import { KeyedSerialQueue, withActionText } from '@anvio/core';
import { BaseChannelAdapter } from './base-channel-adapter.js';
import { ChannelSessionBridge } from './channel-session-bridge.js';

export interface TelegramChannelOptions {
  botToken: string;
  sessionBridge: ChannelSessionBridge;
  sessions: SessionStore;
  defaultAgent?: string;
  voice?: ChannelVoiceOptions;
  voicePipeline?: VoicePipeline;
  onApproval?: (
    sessionId: string,
    requestId: string,
    approved: boolean,
    userId?: string,
  ) => Promise<import('@anvio/core').ApprovalResolveOutcome>;
  /**
   * Registry consulted at start() to sync the Bot API `setMyCommands`
   * picker with what the workspace actually exposes. When absent, the
   * adapter falls back to a small built-in set so the picker is never
   * empty (issue #53). Runtime dispatch of `/foo` messages happens in
   * platform's createInboundHandler — see ADR-0023.
   */
  slashCommands?: SlashCommandRegistry;
}

interface TelegramChatTarget {
  chatId: number;
  messageThreadId?: number;
}

interface TelegramMessageEntity {
  type: string;
  offset: number;
  length: number;
  user?: { id: number; username?: string };
}

interface TelegramFile {
  file_id: string;
  file_name?: string;
}

/** The parts a message and the message it replies to have in common. */
interface TelegramContent {
  text?: string;
  caption?: string;
  /** The same picture in several sizes, smallest first. */
  photo?: TelegramFile[];
  document?: TelegramFile;
  video?: TelegramFile;
  audio?: TelegramFile;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramContent & {
    message_id: number;
    entities?: TelegramMessageEntity[];
    caption_entities?: TelegramMessageEntity[];
    voice?: { file_id: string; mime_type?: string; duration?: number };
    chat: { id: number; type: string };
    message_thread_id?: number;
    from?: { id: number; username?: string };
    reply_to_message?: TelegramContent & { from?: { id: number; is_bot?: boolean } };
    /** Set when the user selected a part of the message they reply to. */
    quote?: { text: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat: { id: number; type?: string }; message_thread_id?: number; message_id?: number; text?: string };
    from?: { id: number };
  };
}

/**
 * Built-in slash-command menu registered via setMyCommands on start. Was
 * missing entirely, so the client's `/` picker stayed empty and users had
 * no discovery path (issue #53). Handlers live in `handleSlashCommand`.
 */
const DEFAULT_SLASH_COMMANDS: Array<{ command: string; description: string }> = [
  { command: 'help', description: 'Show available commands' },
  { command: 'agents', description: 'List workspace agents' },
  { command: 'skills', description: 'List available skills' },
  { command: 'reset', description: 'Start a fresh session in this thread' },
  { command: 'whoami', description: 'Show current agent and user' },
];

/** Telegram expires a chat action after ~5s; refresh just inside that. */
const TYPING_REFRESH_MS = 4000;

function threadKey(chatId: number, topicId?: number): string {
  return `chat:${chatId}:topic:${topicId ?? 0}`;
}

/** Telegram refuses a message with a button that carries more than this. */
const MAX_CALLBACK_BYTES = 64;
const BUTTONS_PER_ROW = 2;

/** Buttons for actions; `rest` are those whose command does not fit in one. */
function actionKeyboard(actions: MessageAction[]) {
  const buttons: Array<{ text: string; callback_data: string }> = [];
  const rest: MessageAction[] = [];
  for (const action of actions) {
    const data = `${action.once ? '1' : 'c'}:${action.command}`;
    if (Buffer.byteLength(data) > MAX_CALLBACK_BYTES) rest.push(action);
    else buttons.push({ text: action.label, callback_data: data });
  }
  const keyboard: (typeof buttons)[] = [];
  for (let i = 0; i < buttons.length; i += BUTTONS_PER_ROW) {
    keyboard.push(buttons.slice(i, i + BUTTONS_PER_ROW));
  }
  return { keyboard, rest };
}

function parseChatTarget(session: {
  channelThread?: { threadId: string };
  metadata?: Record<string, unknown>;
}): TelegramChatTarget | null {
  const meta = session.metadata?.telegram as TelegramChatTarget | undefined;
  if (meta?.chatId) return meta;

  const threadId = session.channelThread?.threadId;
  if (!threadId) return null;
  const match = threadId.match(/^chat:(-?\d+):topic:(\d+)$/);
  if (!match) return null;
  const topic = parseInt(match[2]!, 10);
  return {
    chatId: parseInt(match[1]!, 10),
    messageThreadId: topic > 0 ? topic : undefined,
  };
}

function quotedMessage(
  msg: NonNullable<TelegramUpdate['message']>,
): { from: string; text: string } | undefined {
  const original = msg.reply_to_message;
  const text = msg.quote?.text ?? original?.text ?? original?.caption;
  if (!text) return undefined;
  if (original?.from?.is_bot) return { from: 'a bot', text };
  return { from: original?.from?.id === msg.from?.id ? 'the user' : 'someone else', text };
}

/** Escape the characters Telegram's legacy `Markdown` mode treats as markup. */
function escapeLegacyMarkdown(text: string): string {
  return text.replace(/[_*`[]/g, '\\$&');
}

export class TelegramChannel extends BaseChannelAdapter {
  readonly channelType: ChannelType = 'telegram';
  private polling = false;
  private offset = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly apiBase: string;
  /** Telegram rejects a sendMessage body over 4096 characters. */
  protected readonly maxMessageLength = 4096;
  readonly supportsActions = true;
  protected readonly isLiveChatSurface = true;
  protected readonly supportsNativeTyping = true;
  /** Telegram expires a chat action after ~5s; refresh just inside that. */
  protected readonly typingRefreshMs = TYPING_REFRESH_MS;
  private botUsername: string | null = null;
  private readonly chatQueue = new KeyedSerialQueue();

  constructor(private readonly options: TelegramChannelOptions) {
    super();
    this.apiBase = `https://api.telegram.org/bot${options.botToken}`;
  }

  private async api<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const res = await this.httpRequest(`${this.apiBase}/${method}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return this.readApiResult<T>(method, res);
  }

  private async readApiResult<T>(method: string, res: Response): Promise<T> {
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!json.ok) throw new Error(json.description ?? `Telegram API error: ${method}`);
    return json.result as T;
  }

  /**
   * Legacy `Markdown` treats `_` and `*` as paired delimiters, so ordinary
   * agent output breaks it constantly — an identifier like
   * `anvio_channel__reply` is enough to produce `400 can't parse entities`.
   * The formatted attempt comes first; on a parse failure the same text goes
   * out unformatted, so the user gets plain text instead of nothing (#71).
   */
  private async sendText(
    target: TelegramChatTarget,
    text: string,
    options: { plainText?: string; replyMarkup?: unknown } = {},
  ): Promise<void> {
    const replyMarkup = options.replyMarkup ? { reply_markup: options.replyMarkup } : {};
    try {
      await this.api('sendMessage', {
        chat_id: target.chatId,
        message_thread_id: target.messageThreadId,
        text,
        parse_mode: 'Markdown',
        ...replyMarkup,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/can't parse entities|parse_mode|entity/i.test(message)) throw error;
      console.warn('[Telegram] Markdown rejected, resending as plain text:', message);
      await this.api('sendMessage', {
        chat_id: target.chatId,
        message_thread_id: target.messageThreadId,
        text: options.plainText ?? text,
        ...replyMarkup,
      });
    }
  }

  async sendMessage(sessionId: string, message: OutboundMessage): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseChatTarget(session);
    if (!target) return;

    if (message.type === 'chunk' && message.delta) {
      this.resolveOutboundText(sessionId, message);
      // Deltas are buffered until `done` (per-token editMessageText would
      // blow the Bot API rate limit), so the chat action is the only
      // progress signal the user gets while the turn runs.
      await this.setTyping(sessionId, true);
      return;
    }

    // Anything that renders text ends the "typing…" state — the user can
    // now see output, so the indicator would be a lie.
    await this.setTyping(sessionId, false);

    const text = this.resolveOutboundText(sessionId, message);
    if (!text) return;

    const { keyboard, rest } = actionKeyboard(message.actions ?? []);
    const chunks = this.chunkForDelivery(withActionText(text, rest));
    for (const [i, chunk] of chunks.entries()) {
      const last = i === chunks.length - 1;
      await this.sendText(target, chunk, {
        replyMarkup: last && keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined,
      });
    }
  }

  async sendAttachment(sessionId: string, attachment: OutboundAttachment): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    const target = session ? parseChatTarget(session) : null;
    if (!target) throw new Error(`No Telegram chat for session ${sessionId}`);

    const form = new FormData();
    form.set('chat_id', String(target.chatId));
    if (target.messageThreadId) form.set('message_thread_id', String(target.messageThreadId));
    if (attachment.caption) form.set('caption', attachment.caption);
    form.set('document', this.attachmentBlob(attachment), attachment.filename);

    const res = await this.httpRequest(`${this.apiBase}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    await this.readApiResult('sendDocument', res);
  }

  protected async sendApprovalRequestWithActions(
    sessionId: string,
    request: ApprovalRequestMessage,
  ): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseChatTarget(session);
    if (!target) return;

    // The reason names tools, paths and commands: escaped so the approver reads
    // exactly what will run, and never dropped over an unpaired `_`.
    const text = `⚠️ *Approval required*\nTool: \`${request.toolName}\`\n${escapeLegacyMarkdown(request.reason)}`;
    await this.sendText(target, text, {
      plainText: `⚠️ Approval required\nTool: ${request.toolName}\n${request.reason}`,
      replyMarkup: {
        inline_keyboard: [
          [
            { text: '✅ Approve', callback_data: `approve:${request.requestId}` },
            { text: '❌ Reject', callback_data: `reject:${request.requestId}` },
          ],
        ],
      },
    });
  }

  protected async sendTypingSignal(sessionId: string): Promise<void> {
    const session = await this.options.sessions.get(sessionId);
    if (!session) return;
    const target = parseChatTarget(session);
    if (!target) return;
    await this.api('sendChatAction', {
      chat_id: target.chatId,
      message_thread_id: target.messageThreadId,
      action: 'typing',
    });
  }

  async start(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    void this.bootstrap();
    void this.pollLoop();
    console.log('[Telegram] Bot polling started');
  }

  private async bootstrap(): Promise<void> {
    try {
      const me = await this.api<{ username?: string }>('getMe');
      if (me?.username) this.botUsername = me.username.toLowerCase();
    } catch (error) {
      console.error(
        '[Telegram] getMe failed:',
        error instanceof Error ? error.message : error,
      );
    }
    // Register the client's slash-command picker. Was missing entirely
    // before v2.0.2 — issue #53. As of v2.1.0 the list is generated from
    // the workspace-scoped SlashCommandRegistry (ADR-0023) when one is
    // supplied, and falls back to a small hardcoded set otherwise. Failure
    // is non-fatal; the picker stays empty but polling and dispatch still
    // work.
    const commands = this.options.slashCommands
      ? buildTelegramCommandList(this.options.slashCommands.list())
      : DEFAULT_SLASH_COMMANDS;
    try {
      await this.api('setMyCommands', { commands });
    } catch (error) {
      // Telegram fails the whole batch on the first invalid entry
      // (regression: issue #59, v2.3.0). buildTelegramCommandList already
      // sanitises/filters; log so an unexpected shape is still visible.
      console.error(
        '[Telegram] setMyCommands failed:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  async stop(): Promise<void> {
    this.polling = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.releaseAllBuffers();
  }

  private async pollLoop(): Promise<void> {
    while (this.polling) {
      try {
        const updates = await this.api<TelegramUpdate[]>('getUpdates', {
          offset: this.offset,
          timeout: 25,
          allowed_updates: ['message', 'callback_query'],
        });
        for (const update of updates ?? []) {
          // Offset advances first, so a failing update is dropped rather than
          // retried forever. Handling it in its own try/catch is what keeps
          // that decision to one update instead of silently discarding every
          // sibling left in the batch (issue #73).
          this.offset = update.update_id + 1;
          this.dispatchUpdate(update);
        }
      } catch (error) {
        console.error('[Telegram] Poll error:', error instanceof Error ? error.message : error);
        await sleep(3000);
      }
    }
  }

  /**
   * Hand an update off without waiting for it. Awaiting each update made one long
   * agent turn stall polling for every chat on the bot (audit CQ-007). Messages
   * stay ordered per chat/topic; button callbacks are never queued, because the
   * turn ahead of them may be the one waiting for that approval.
   */
  private dispatchUpdate(update: TelegramUpdate): void {
    const fail = (error: unknown) => {
      console.error(
        `[Telegram] Update ${update.update_id} failed:`,
        error instanceof Error ? error.message : error,
      );
    };
    if (update.callback_query || !update.message) {
      this.handleUpdate(update).catch(fail);
      return;
    }
    const key = `${update.message.chat.id}:${update.message.message_thread_id ?? 0}`;
    this.chatQueue.run(key, () => this.handleUpdate(update)).catch(fail);
  }

  private async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await this.handleCallback(update.callback_query);
      return;
    }
    const msg = update.message;
    if (!msg?.from) return;

    const chatId = msg.chat.id;
    const topicId = msg.message_thread_id;
    const threadId = threadKey(chatId, topicId);
    const userId = `telegram:${msg.from.id}`;

    const session = await this.options.sessionBridge.resolveOrCreate(
      'telegram',
      threadId,
      userId,
      this.options.defaultAgent,
    );

    if (!session.metadata?.telegram) {
      await this.options.sessions.update(session.id, {
        metadata: {
          ...session.metadata,
          telegram: { chatId, messageThreadId: topicId },
        },
      });
    }

    const isDm = msg.chat.type === 'private';

    if (msg.voice && isChannelVoiceEnabled(this.options)) {
      await this.handleVoiceMessage(msg, session.id, userId, threadId, isDm);
      return;
    }

    const text = msg.text ?? msg.caption ?? '';
    const files = [...this.filesOf(msg), ...this.filesOf(msg.reply_to_message)];
    if (!text && files.length === 0) return;

    const normalized = text.trim().toLowerCase();
    if (normalized === 'approve' || normalized === 'reject') {
      const pending = session.pendingApproval;
      if (pending && this.options.onApproval) {
        const approved = normalized === 'approve';
        const outcome = await this.options.onApproval(session.id, pending.id, approved, userId);
        const target = { chatId: msg.chat.id, messageThreadId: msg.message_thread_id };
        if (outcome.status === 'resolved') {
          await this.sendText(target, approved ? '✅ Approved — running the action now.' : '🚫 Rejected.');
        } else if (outcome.status === 'not_authorized') {
          await this.sendText(target, '⛔ You are not an approver for this action.');
        } else {
          await this.sendText(target, 'This approval is no longer pending.');
        }
        return;
      }
    }

    // Slash-command dispatch lives in createInboundHandler now (ADR-0023);
    // the adapter forwards the raw text and the router short-circuits
    // known commands. Unknown `/foo` that reaches the model is escaped
    // there too so downstream vendors don't treat it as a CLI directive
    // (issue #54(b)).
    const entities = msg.entities ?? msg.caption_entities ?? [];
    const mentionedBot = this.detectBotMention(text, entities);

    await this.dispatchInbound({
      sessionId: session.id,
      userId,
      content: text,
      channel: 'telegram',
      channelThreadId: threadId,
      quoted: quotedMessage(msg),
      files,
      metadata: { isDm, mentionedBot },
    });
  }

  private filesOf(content: TelegramContent | undefined): InboundFile[] {
    if (!content) return [];
    const { document, video, audio } = content;
    const photo = content.photo?.at(-1);
    const found: Array<[TelegramFile | undefined, string]> = [
      [photo, 'photo.jpg'],
      [document, 'document'],
      [video, 'video.mp4'],
      [audio, 'audio.mp3'],
    ];
    return found.flatMap(([file, fallbackName]) =>
      file
        ? [{ filename: file.file_name ?? fallbackName, load: () => this.download(file.file_id) }]
        : [],
    );
  }

  /** Telegram refuses `getFile` above 20 MB, so that is the size limit. */
  private async download(fileId: string): Promise<Buffer> {
    const file = await this.api<{ file_path: string }>('getFile', { file_id: fileId });
    const res = await fetch(
      `https://api.telegram.org/file/bot${this.options.botToken}/${file.file_path}`,
    );
    if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  private detectBotMention(text: string, entities: TelegramMessageEntity[]): boolean {
    if (!this.botUsername) return false;
    const uname = this.botUsername;
    for (const entity of entities) {
      if (entity.type === 'mention') {
        const at = text.slice(entity.offset, entity.offset + entity.length);
        if (at.toLowerCase() === `@${uname}`) return true;
      } else if (entity.type === 'text_mention') {
        if (entity.user?.username?.toLowerCase() === uname) return true;
      } else if (entity.type === 'bot_command') {
        const cmd = text.slice(entity.offset, entity.offset + entity.length);
        if (cmd.toLowerCase().endsWith(`@${uname}`)) return true;
      }
    }
    return false;
  }

  // Slash dispatch moved to platform's createInboundHandler in v2.1.0
  // (ADR-0023). Adapter keeps the escape utility below for the fall-
  // through path only.

  private async handleVoiceMessage(
    msg: NonNullable<TelegramUpdate['message']>,
    sessionId: string,
    userId: string,
    threadId: string,
    isDm: boolean,
  ): Promise<void> {
    const voice = msg.voice;
    if (!voice || !this.options.voicePipeline) return;

    try {
      const audio = await this.download(voice.file_id);
      const transcript = await transcribeInboundAudio(
        this.options.voicePipeline,
        audio,
        voice.mime_type ?? 'audio/ogg',
      );
      await this.dispatchInbound({
        sessionId,
        userId,
        content: voiceInboundContent(transcript),
        channel: 'telegram',
        channelThreadId: threadId,
        metadata: { voice: true, transcript, isDm },
      });
    } catch (error) {
      console.error(
        '[Telegram] Voice transcribe failed:',
        error instanceof Error ? error.message : error,
      );
      await this.dispatchInbound({
        sessionId,
        userId,
        content: '[voice] (transcription failed)',
        channel: 'telegram',
        channelThreadId: threadId,
        metadata: { voice: true, error: true, isDm },
      });
    }
  }

  /** A button does what typing its command does, as the person who pressed it. */
  private async handleActionButton(
    cq: NonNullable<TelegramUpdate['callback_query']>,
    command: string,
    once: boolean,
  ): Promise<void> {
    const message = cq.message!;
    // Answered first: until then the client shows the button as loading.
    await this.api('answerCallbackQuery', { callback_query_id: cq.id });
    if (!cq.from) return;
    const userId = `telegram:${cq.from.id}`;
    const threadId = threadKey(message.chat.id, message.message_thread_id);
    const session = await this.options.sessionBridge.resolveOrCreate(
      'telegram',
      threadId,
      userId,
      this.options.defaultAgent,
    );
    if (once && message.message_id !== undefined) {
      await this.api('editMessageReplyMarkup', {
        chat_id: message.chat.id,
        message_id: message.message_id,
        reply_markup: { inline_keyboard: [] },
      }).catch((error: unknown) =>
        console.warn(
          '[Telegram] could not remove used buttons:',
          error instanceof Error ? error.message : error,
        ),
      );
    }
    await this.dispatchInbound({
      sessionId: session.id,
      userId,
      content: command,
      channel: 'telegram',
      channelThreadId: threadId,
      metadata: { isDm: message.chat.type === 'private' },
    });
  }

  private async handleCallback(cq: NonNullable<TelegramUpdate['callback_query']>): Promise<void> {
    if (!cq.data || !cq.message) return;
    const command = /^([c1]):(\/[^]*)$/.exec(cq.data);
    if (command) {
      await this.handleActionButton(cq, command[2]!, command[1] === '1');
      return;
    }
    const [action, requestId] = cq.data.split(':');
    if (!requestId || !this.options.onApproval) return;

    const chatId = cq.message.chat.id;
    const threadId = threadKey(chatId, cq.message.message_thread_id);
    const session = await this.options.sessions.getByChannelThread('telegram', threadId);

    if (!session) {
      await this.api('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: 'This approval has expired — its session is no longer available.',
        show_alert: true,
      });
      return;
    }

    const approved = action === 'approve';
    const tgUser = cq.from?.id ? `telegram:${cq.from.id}` : undefined;
    const outcome = await this.options.onApproval(session.id, requestId, approved, tgUser);

    // Telegram supports an ephemeral, per-user alert — the clearest UX for an
    // inline button — so surface the outcome natively here rather than spamming
    // the thread. Channels without this affordance fall back to a thread
    // message from create-channels `notifyApprovalOutcome`.
    const TOAST: Record<string, string | undefined> = {
      resolved: '✅ Approved — running the action now.',
      rejected: '🚫 Rejected.',
      not_authorized: '⛔ You are not an approver for this action.',
      not_found: 'This approval is no longer pending.',
      already_resolved: 'This approval has already been decided.',
      expired: '⏰ This approval has expired.',
    };
    const toast =
      outcome.status === 'resolved' ? TOAST[approved ? 'resolved' : 'rejected'] : TOAST[outcome.status];

    await this.api('answerCallbackQuery', {
      callback_query_id: cq.id,
      ...(toast ? { text: toast, show_alert: true } : {}),
    });

    // A spent prompt must not keep its Approve/Reject buttons: edit the message
    // to record the outcome and drop the inline keyboard. `not_authorized` is
    // the one case we leave intact — a real approver can still act on it.
    const RESULT_LINE: Record<string, string | undefined> = {
      resolved: approved
        ? `✅ Approved${tgUser ? ` by ${tgUser}` : ''}`
        : `🚫 Rejected${tgUser ? ` by ${tgUser}` : ''}`,
      not_found: '⚠️ No longer pending.',
      already_resolved: '☑️ Already decided.',
      expired: '⏰ Expired.',
    };
    const resultLine = RESULT_LINE[outcome.status];
    if (resultLine && cq.message.message_id !== undefined) {
      const original = (cq.message.text ?? 'Approval required').trim();
      try {
        await this.api('editMessageText', {
          chat_id: chatId,
          message_id: cq.message.message_id,
          text: `${original}\n\n${resultLine}`,
          reply_markup: { inline_keyboard: [] },
        });
      } catch (error) {
        // "message is not modified" / "message to edit not found" are benign —
        // the toast already told the user; the stale keyboard is the only cost.
        console.warn(
          '[Telegram] could not edit approval message:',
          error instanceof Error ? error.message : String(error),
        );
      }
    }
  }
}


function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Prefix a bare-slash prompt with a zero-width space so the Claude Agent
 * SDK treats it as user text rather than a CLI slash-command (`/help`,
 * `/model`, `/clear`, …). Without this, `/`-prefixed prompts that fall
 * through the adapter's own dispatcher hit the SDK and come back empty —
 * the run finishes with an empty assistant reply and, because the worker
 * still fires task_completed, the user sees only the completion
 * notification with no content (issue #54(b)). The zero-width space is
 * invisible in the transcript but breaks the SDK's slash-command match.
 */
export function escapeLeadingSlash(text: string): string {
  return text.startsWith('/') ? `\u200b${text}` : text;
}

/**
 * Telegram limits command descriptions to 256 chars but the picker
 * truncates far earlier; keep it under 100 so the visible line reads
 * cleanly across mobile widths.
 */
function truncateDescription(text: string): string {
  return text.length > 96 ? `${text.slice(0, 93)}...` : text;
}

/**
 * Telegram Bot API constrains command names to `[a-z0-9_]{1,32}`. Any
 * other character (`-`, `.`, uppercase, whitespace) causes `setMyCommands`
 * to reject the ENTIRE batch (issue #59). Sanitise per-entry:
 *   - drop `syncable === false` entries (router still dispatches them);
 *   - lower-case, replace `-`/`.`/whitespace with `_`, drop everything else;
 *   - truncate at 32;
 *   - skip entries that end up empty or start with a digit (Telegram wants
 *     the first char to be a letter or underscore).
 *
 * Exported so unit tests can pin the shape without spinning a bot.
 */
export function buildTelegramCommandList(
  commands: Array<{ name: string; description: string; syncable?: boolean }>,
): Array<{ command: string; description: string }> {
  const out: Array<{ command: string; description: string }> = [];
  const seen = new Set<string>();
  for (const c of commands) {
    if (c.syncable === false) continue;
    const sanitized = c.name
      .toLowerCase()
      .replace(/[-.\s]+/g, '_')
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 32)
      .replace(/^[^a-z_]+/, '');
    if (!sanitized || !/[a-z0-9]/.test(sanitized)) {
      console.warn(`[Telegram] skipping unsyncable command name: ${c.name}`);
      continue;
    }
    if (seen.has(sanitized)) continue;
    seen.add(sanitized);
    out.push({ command: sanitized, description: truncateDescription(c.description) });
  }
  return out;
}
