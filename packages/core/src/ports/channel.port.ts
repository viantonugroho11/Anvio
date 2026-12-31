import type { ChannelType } from '../types/common.js';
import type {
  AgentNotification,
  ApprovalRequestMessage,
  ProgressUpdate,
} from '../types/channel.js';

export interface InboundMessage {
  sessionId: string;
  userId: string;
  content: string;
  channel: ChannelType;
  /** Maps external thread/topic to agent session */
  channelThreadId?: string;
  /**
   * Who wrote it, for a conversation with several people. Called only after the harness
   * gate lets the sender through.
   */
  describeSender?(): Promise<string>;
  /** The message this one replies to. */
  quoted?: { from: string; text: string };
  /** Loaded only after the harness gate lets the sender through. */
  files?: InboundFile[];
  metadata?: Record<string, unknown>;
}

export interface InboundFile {
  filename: string;
  load(): Promise<Uint8Array>;
}

/** Something the user can do next, sent back as a slash command. */
export interface MessageAction {
  label: string;
  command: string;
  /** Doing it settles the message, so its buttons go away. */
  once?: boolean;
}

/** For channels without buttons: the commands as text under the message. */
export function withActionText(content: string, actions: MessageAction[] = []): string {
  if (actions.length === 0) return content;
  return `${content}\n\n${actions.map((a) => `${a.label}: ${a.command}`).join('\n')}`;
}

export interface OutboundMessage {
  sessionId: string;
  content?: string;
  delta?: string;
  type: 'message' | 'chunk' | 'done' | 'error';
  error?: string;
  /** Offered with `content`: as buttons, or as text where there are none. */
  actions?: MessageAction[];
  metadata?: Record<string, unknown>;
}

/** A file delivered to the user as a native attachment. */
export interface OutboundAttachment {
  filename: string;
  mimeType: string;
  data: Uint8Array;
  caption?: string;
}

export type InboundMessageHandler = (message: InboundMessage) => Promise<void>;

/**
 * ChannelAdapter — transport layer only.
 * Agent Runtime never imports channel-specific code.
 * New channels (Teams, Matrix, Line, Signal) implement this interface.
 */
export interface ChannelAdapter {
  readonly channelType: ChannelType;
  /** Shows `OutboundMessage.actions` as buttons; others get them as text from the hub. */
  readonly supportsActions?: boolean;
  sendMessage(sessionId: string, message: OutboundMessage): Promise<void>;
  sendProgress?(sessionId: string, update: ProgressUpdate): Promise<void>;
  sendNotification?(sessionId: string, notification: AgentNotification): Promise<void>;
  sendApprovalRequest?(sessionId: string, request: ApprovalRequestMessage): Promise<void>;
  /**
   * Toggle the channel's native "working on it" indicator (Telegram's
   * sendChatAction, Slack's typing event, …). Optional — adapters without
   * one simply omit it. Implementations must be idempotent and must not
   * leak timers: the worker calls it once when a turn starts and once when
   * it ends, including on the failure path (issue #70).
   */
  setTyping?(sessionId: string, active: boolean): Promise<void>;
  /**
   * Say what the agent does while the indicator shows, or that it thinks when
   * `activity` is undefined. Must return at once: the turn waits for it.
   */
  setActivity?(sessionId: string, activity: string | undefined): void;
  /**
   * Upload a file into the conversation. Optional — adapters without file support
   * omit it. Must throw when the file was not delivered, so the agent never tells
   * the user about an attachment that is not there.
   */
  sendAttachment?(sessionId: string, attachment: OutboundAttachment): Promise<void>;
  onMessage(handler: InboundMessageHandler): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface ChannelHubPort {
  register(adapter: ChannelAdapter): void;
  getAdapter(channel: ChannelType): ChannelAdapter | undefined;
  sendMessage(channel: ChannelType, sessionId: string, message: OutboundMessage): Promise<void>;
  sendProgress(channel: ChannelType, sessionId: string, update: ProgressUpdate): Promise<void>;
  sendNotification(
    channel: ChannelType,
    sessionId: string,
    notification: AgentNotification,
  ): Promise<void>;
  sendApprovalRequest(
    channel: ChannelType,
    sessionId: string,
    request: ApprovalRequestMessage,
  ): Promise<void>;
  /** Forwards to the adapter's `setTyping` when it has one; no-op otherwise. */
  setTyping?(channel: ChannelType, sessionId: string, active: boolean): Promise<void>;
  /** Forwards to the adapter's `setActivity` when it has one; no-op otherwise. */
  setActivity?(channel: ChannelType, sessionId: string, activity: string | undefined): void;
  /** Unlike the other sends, throws when the channel cannot deliver files. */
  sendAttachment?(
    channel: ChannelType,
    sessionId: string,
    attachment: OutboundAttachment,
  ): Promise<void>;
  /** Starts every adapter; resolves with the ones that failed instead of rejecting. */
  startAll(): Promise<ChannelStartFailure[]>;
  stopAll(): Promise<void>;
}

export interface ChannelStartFailure {
  channel: ChannelType;
  error: string;
}
