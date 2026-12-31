import type {
  ChannelAdapter,
  ChannelType,
  InboundMessage,
  SessionStore,
  SlashCommandRegistry,
} from '@anvio/core';
import { resetSession } from '@anvio/core';
import type { HarnessGatewayPort } from '@anvio/core';
import type { EventBusLike } from '@anvio/events';
import { EventSubjects } from '@anvio/events';
import type { ChannelHubBundle } from './channel-hub-bundle.js';
import { ChannelHub } from './channel-hub.js';
import { ChannelSessionBridge } from './channel-session-bridge.js';
import { CliChannel } from './cli-channel.js';
import { DiscordChannel } from './discord.js';
import { EmailChannel } from './email.js';
import { composeInboundContent } from './inbound-context.js';
import { FeishuChannel } from './feishu-channel.js';
import { GoogleChatChannel } from './google-chat.js';
import { MatrixChannel } from './matrix.js';
import { RestApiChannel } from './rest-api.js';
import { SignalChannel } from './signal.js';
import { SmsChannel } from './sms-channel.js';
import { SlackChannel } from './slack.js';
import { TeamsChannel } from './teams.js';
import { TelegramChannel } from './telegram.js';
import { WebChatChannel } from './web-chat.js';
import { WhatsAppChannel } from './whatsapp.js';
import { MattermostChannel } from './mattermost.js';
import { VoicePipeline } from '@anvio/voice';
import type { ChannelVoiceOptions } from '@anvio/voice';

export interface SlackChannelConfig {
  enabled?: boolean;
  botToken?: string;
  appToken?: string;
  defaultAgent?: string;
}

export interface WhatsAppChannelConfig {
  enabled?: boolean;
  accessToken?: string;
  phoneNumberId?: string;
  verifyToken?: string;
  defaultAgent?: string;
}

export interface ChannelConfig {
  voice?: ChannelVoiceOptions;
  telegram?: {
    enabled?: boolean;
    botToken?: string;
    defaultAgent?: string;
    voice?: ChannelVoiceOptions;
  };
  discord?: {
    enabled?: boolean;
    botToken?: string;
    defaultAgent?: string;
    voice?: ChannelVoiceOptions;
  };
  slack?: SlackChannelConfig;
  whatsapp?: WhatsAppChannelConfig;
  teams?: {
    enabled?: boolean;
    appId?: string;
    appPassword?: string;
    serviceUrl?: string;
    defaultAgent?: string;
  };
  matrix?: {
    enabled?: boolean;
    homeserverUrl?: string;
    accessToken?: string;
    userId?: string;
    roomId?: string;
    defaultAgent?: string;
  };
  email?: {
    enabled?: boolean;
    smtpHost?: string;
    imapHost?: string;
    imapPort?: number;
    pollIntervalMs?: number;
    username?: string;
    password?: string;
    defaultAgent?: string;
  };
  signal?: {
    enabled?: boolean;
    signalCliPath?: string;
    phoneNumber?: string;
    defaultAgent?: string;
  };
  googleChat?: {
    enabled?: boolean;
    webhookUrl?: string;
    serviceAccountPath?: string;
    space?: string;
    defaultAgent?: string;
  };
  feishu?: {
    enabled?: boolean;
    webhookUrl?: string;
    defaultAgent?: string;
  };
  sms?: {
    enabled?: boolean;
    accountSid?: string;
    authToken?: string;
    fromNumber?: string;
    defaultAgent?: string;
  };
  mattermost?: {
    enabled?: boolean;
    serverUrl?: string;
    botToken?: string;
    defaultAgent?: string;
  };
}

export interface CreateChannelHubOptions {
  sessions: SessionStore;
  eventBus: EventBusLike;
  defaultAgent: string;
  defaultUserId: string;
  /** Where files sent by users are saved; without it they cannot be received. */
  workspaceRoot?: string;
  channels?: ChannelConfig;
  onApproval?: (
    sessionId: string,
    requestId: string,
    approved: boolean,
    userId?: string,
  ) => Promise<import('@anvio/core').ApprovalResolveOutcome>;
  harness?: HarnessGatewayPort;
  hub?: ChannelHub;
  /**
   * Cross-channel slash-command router (ADR-0023). When present, inbound
   * messages starting with `/` are dispatched here BEFORE the harness
   * gate. A `swallow: true` result short-circuits — no AGENT_RUN_REQUESTED
   * is published — and its `reply` is sent back on the same channel.
   * Adapters that also have a native picker (Telegram setMyCommands,
   * Discord Application Commands, etc.) additionally read `registry.list()`
   * to sync their client-side menu. Optional so tests and legacy callers
   * remain unaffected.
   */
  slashCommands?: SlashCommandRegistry;
  /**
   * Extra adapters registered after the built-ins (same channelType replaces the
   * built-in). Used by simulation mode (ADR 0033) to swap in SimulatedChannel.
   */
  extraAdapters?: (deps: {
    sessionBridge: ChannelSessionBridge;
    onApproval: NonNullable<CreateChannelHubOptions['onApproval']>;
  }) => ChannelAdapter[];
}

/**
 * Channels that surface the approval outcome themselves with a richer, native
 * affordance (e.g. Telegram's ephemeral per-user alert), so the central thread
 * fallback must NOT also fire for them — otherwise the user sees it twice.
 * Everything else gets the thread message below.
 */
export const CHANNELS_WITH_NATIVE_APPROVAL_FEEDBACK = new Set<ChannelType>(['telegram', 'slack']);

/**
 * Human-readable reason posted back to the channel when an approval tap cannot
 * be applied, for channels without a native affordance. Centralising it means
 * Slack, Discord, Mattermost, Teams, WhatsApp, web, CLI, … all tell the user
 * why nothing happened instead of leaving a dead button. `resolved` is absent:
 * a successful decision continues the run and needs no extra chatter.
 */
export const APPROVAL_OUTCOME_MESSAGE: Record<string, string | undefined> = {
  not_authorized: '⛔ Approval not applied — you are not an approver for this action.',
  not_found: 'This approval is no longer pending.',
  already_resolved: 'This approval has already been decided.',
  expired: '⏰ This approval has expired.',
};

/**
 * Default approval resolver shared by every registered adapter. It resolves the
 * tap through the harness approver policy, posts a human-readable reason to the
 * originating channel for any non-resolved outcome, and publishes
 * APPROVAL_DECIDED on success. Adapters only acknowledge their own control
 * (e.g. Telegram's callback spinner); they do not reinvent this feedback.
 */
export function createApprovalHandler(deps: {
  harness?: HarnessGatewayPort;
  sessions: SessionStore;
  hub: ChannelHub;
  eventBus: EventBusLike;
}): (
  sessionId: string,
  requestId: string,
  approved: boolean,
  userId?: string,
) => Promise<import('@anvio/core').ApprovalResolveOutcome> {
  const notify = async (sessionId: string, status: string): Promise<void> => {
    const content = APPROVAL_OUTCOME_MESSAGE[status];
    if (!content) return;
    const session = await deps.sessions.get(sessionId);
    if (!session) return;
    const channel = session.channel as ChannelType;
    // Button channels with their own native feedback (Telegram) already told
    // the user; don't double up with a thread message.
    if (CHANNELS_WITH_NATIVE_APPROVAL_FEEDBACK.has(channel)) return;
    await deps.hub.sendMessage(channel, sessionId, {
      sessionId,
      type: 'message',
      content,
    });
  };

  return async (sessionId, requestId, approved, userId) => {
    if (deps.harness?.enabled && userId) {
      const outcome = await deps.harness.resolveApproval(sessionId, requestId, userId, approved);
      if (outcome.status !== 'resolved') {
        await notify(sessionId, outcome.status);
        return outcome;
      }
    } else {
      await deps.sessions.update(sessionId, { pendingApproval: undefined });
    }
    await deps.eventBus.publish(EventSubjects.APPROVAL_DECIDED, 'anvio.approval.decided', {
      sessionId,
      requestId,
      approved,
    });
    return { status: 'resolved' };
  };
}

export function createChannelHub(options: CreateChannelHubOptions): ChannelHubBundle {
  const hub = options.hub ?? new ChannelHub();
  let whatsapp: WhatsAppChannel | undefined;

  const bridge = new ChannelSessionBridge(options.sessions, {
    defaultAgent: options.defaultAgent,
    defaultUserId: options.defaultUserId,
  });

  const onInbound = createInboundHandler(
    options.eventBus,
    options.sessions,
    options.defaultAgent,
    options.harness,
    options.slashCommands,
    hub,
    options.workspaceRoot,
  );
  const onApproval =
    options.onApproval ??
    createApprovalHandler({
      harness: options.harness,
      sessions: options.sessions,
      hub,
      eventBus: options.eventBus,
    });

  const voicePipeline = resolveVoicePipeline(options.channels);

  registerAdapter(hub, new WebChatChannel(), onInbound);
  registerAdapter(hub, new CliChannel(), onInbound);
  registerAdapter(hub, new RestApiChannel(), onInbound);

  const telegramToken = options.channels?.telegram?.botToken ?? process.env.TELEGRAM_BOT_TOKEN;
  if (options.channels?.telegram?.enabled && telegramToken) {
    registerAdapter(
      hub,
      new TelegramChannel({
        botToken: telegramToken,
        sessionBridge: bridge,
        sessions: options.sessions,
        defaultAgent: options.channels.telegram.defaultAgent ?? options.defaultAgent,
        voice: mergeVoiceOptions(options.channels, options.channels.telegram.voice),
        voicePipeline,
        onApproval,
        slashCommands: options.slashCommands,
      }),
      onInbound,
    );
  }

  const discordToken = options.channels?.discord?.botToken ?? process.env.DISCORD_BOT_TOKEN;
  if (options.channels?.discord?.enabled && discordToken) {
    registerAdapter(
      hub,
      new DiscordChannel({
        botToken: discordToken,
        sessionBridge: bridge,
        sessions: options.sessions,
        defaultAgent: options.channels.discord.defaultAgent ?? options.defaultAgent,
        voice: mergeVoiceOptions(options.channels, options.channels.discord.voice),
        voicePipeline,
        onApproval,
      }),
      onInbound,
    );
  }

  const slackBotToken = options.channels?.slack?.botToken ?? process.env.SLACK_BOT_TOKEN;
  const slackAppToken = options.channels?.slack?.appToken ?? process.env.SLACK_APP_TOKEN;
  if (options.channels?.slack?.enabled && slackBotToken && slackAppToken) {
    registerAdapter(
      hub,
      new SlackChannel({
        botToken: slackBotToken,
        appToken: slackAppToken,
        sessionBridge: bridge,
        sessions: options.sessions,
        defaultAgent: options.channels.slack.defaultAgent ?? options.defaultAgent,
        threadOwner: async (threadId) => options.harness?.getThreadOwner?.('slack', threadId),
        onApproval,
      }),
      onInbound,
    );
  }

  const waAccessToken =
    options.channels?.whatsapp?.accessToken ?? process.env.WHATSAPP_ACCESS_TOKEN;
  const waPhoneNumberId =
    options.channels?.whatsapp?.phoneNumberId ?? process.env.WHATSAPP_PHONE_NUMBER_ID;
  // No fallback. `'anvio-verify'` used to sit here, which meant any deployment
  // that never set the variable would complete Meta's handshake for anyone who
  // had read this file — and it looked configured while doing so (issue #39).
  const waVerifyToken =
    options.channels?.whatsapp?.verifyToken ?? process.env.WHATSAPP_VERIFY_TOKEN ?? '';

  if (options.channels?.whatsapp?.enabled && waAccessToken && waPhoneNumberId) {
    whatsapp = new WhatsAppChannel({
      accessToken: waAccessToken,
      phoneNumberId: waPhoneNumberId,
      verifyToken: waVerifyToken,
      sessionBridge: bridge,
      sessions: options.sessions,
      defaultAgent: options.channels.whatsapp.defaultAgent ?? options.defaultAgent,
      onApproval,
    });
    registerAdapter(hub, whatsapp, onInbound);
  }

  const bridgeOpts = { sessionBridge: bridge, sessions: options.sessions, onApproval };

  registerAdapter(
    hub,
    new TeamsChannel({
      ...bridgeOpts,
      appId: options.channels?.teams?.appId ?? process.env.TEAMS_APP_ID,
      appPassword: options.channels?.teams?.appPassword ?? process.env.TEAMS_APP_PASSWORD,
      serviceUrl: options.channels?.teams?.serviceUrl ?? process.env.TEAMS_SERVICE_URL,
      defaultAgent: options.channels?.teams?.defaultAgent ?? options.defaultAgent,
    }),
    onInbound,
  );

  registerAdapter(
    hub,
    new MatrixChannel({
      ...bridgeOpts,
      homeserverUrl: options.channels?.matrix?.homeserverUrl ?? process.env.MATRIX_HOMESERVER_URL,
      accessToken: options.channels?.matrix?.accessToken ?? process.env.MATRIX_ACCESS_TOKEN,
      userId: options.channels?.matrix?.userId ?? process.env.MATRIX_USER_ID,
      roomId: options.channels?.matrix?.roomId ?? process.env.MATRIX_ROOM_ID,
      defaultAgent: options.channels?.matrix?.defaultAgent ?? options.defaultAgent,
    }),
    onInbound,
  );

  if (options.channels?.email?.enabled) {
    registerAdapter(
      hub,
      new EmailChannel({
        ...bridgeOpts,
        smtpHost: options.channels.email.smtpHost ?? process.env.EMAIL_SMTP_HOST,
        imapHost: options.channels.email.imapHost ?? process.env.EMAIL_IMAP_HOST,
        imapPort: options.channels.email.imapPort ?? Number(process.env.EMAIL_IMAP_PORT ?? 993),
        pollIntervalMs:
          options.channels.email.pollIntervalMs ??
          Number(process.env.EMAIL_POLL_INTERVAL_MS ?? 60_000),
        username: options.channels.email.username ?? process.env.EMAIL_USERNAME,
        password: options.channels.email.password ?? process.env.EMAIL_PASSWORD,
        fromAddress: process.env.EMAIL_FROM,
        defaultAgent: options.channels.email.defaultAgent ?? options.defaultAgent,
      }),
      onInbound,
    );
  }

  if (options.channels?.signal?.enabled) {
    registerAdapter(
      hub,
      new SignalChannel({
        ...bridgeOpts,
        signalCliPath: options.channels.signal.signalCliPath ?? process.env.SIGNAL_CLI_PATH,
        phoneNumber: options.channels.signal.phoneNumber ?? process.env.SIGNAL_PHONE_NUMBER,
        defaultAgent: options.channels.signal.defaultAgent ?? options.defaultAgent,
      }),
      onInbound,
    );
  }

  const googleChatWebhook =
    options.channels?.googleChat?.webhookUrl ?? process.env.GOOGLE_CHAT_WEBHOOK_URL;
  const googleChatSa =
    options.channels?.googleChat?.serviceAccountPath ?? process.env.GOOGLE_CHAT_SERVICE_ACCOUNT;
  if (options.channels?.googleChat?.enabled && (googleChatWebhook || googleChatSa)) {
    registerAdapter(
      hub,
      new GoogleChatChannel({
        ...bridgeOpts,
        webhookUrl: googleChatWebhook,
        serviceAccountPath: googleChatSa,
        space: options.channels.googleChat.space ?? process.env.GOOGLE_CHAT_SPACE,
        defaultAgent: options.channels.googleChat.defaultAgent ?? options.defaultAgent,
      }),
      onInbound,
    );
  }

  const feishuWebhook = options.channels?.feishu?.webhookUrl ?? process.env.FEISHU_WEBHOOK_URL;
  if (options.channels?.feishu?.enabled && feishuWebhook) {
    registerAdapter(
      hub,
      new FeishuChannel({
        ...bridgeOpts,
        webhookUrl: feishuWebhook,
        defaultAgent: options.channels.feishu.defaultAgent ?? options.defaultAgent,
      }),
      onInbound,
    );
  }

  const twilioSid = options.channels?.sms?.accountSid ?? process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = options.channels?.sms?.authToken ?? process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = options.channels?.sms?.fromNumber ?? process.env.TWILIO_FROM_NUMBER;
  if (options.channels?.sms?.enabled && twilioSid && twilioToken && twilioFrom) {
    registerAdapter(
      hub,
      new SmsChannel({
        ...bridgeOpts,
        accountSid: twilioSid,
        authToken: twilioToken,
        fromNumber: twilioFrom,
        defaultAgent: options.channels.sms.defaultAgent ?? options.defaultAgent,
      }),
      onInbound,
    );
  }

  const mattermostUrl =
    options.channels?.mattermost?.serverUrl ?? process.env.MATTERMOST_SERVER_URL;
  const mattermostToken =
    options.channels?.mattermost?.botToken ?? process.env.MATTERMOST_BOT_TOKEN;
  if (options.channels?.mattermost?.enabled && mattermostUrl && mattermostToken) {
    registerAdapter(
      hub,
      new MattermostChannel({
        serverUrl: mattermostUrl,
        botToken: mattermostToken,
        sessionBridge: bridge,
        sessions: options.sessions,
        defaultAgent: options.channels.mattermost.defaultAgent ?? options.defaultAgent,
        onApproval,
      }),
      onInbound,
    );
  }

  for (const adapter of options.extraAdapters?.({ sessionBridge: bridge, onApproval }) ?? []) {
    registerAdapter(hub, adapter, onInbound);
  }

  return { hub, whatsapp };
}

function resolveVoicePipeline(channels?: ChannelConfig): VoicePipeline | undefined {
  const globalVoice = channels?.voice?.enabled === true;
  const telegramVoice = channels?.telegram?.voice?.enabled === true;
  const discordVoice = channels?.discord?.voice?.enabled === true;
  const envVoice = process.env.ANVIO_CHANNEL_VOICE === '1';
  if (globalVoice || telegramVoice || discordVoice || envVoice) {
    return new VoicePipeline();
  }
  return undefined;
}

function mergeVoiceOptions(
  channels: ChannelConfig | undefined,
  channelVoice?: ChannelVoiceOptions,
): ChannelVoiceOptions | undefined {
  const enabled =
    channelVoice?.enabled === true ||
    channels?.voice?.enabled === true ||
    process.env.ANVIO_CHANNEL_VOICE === '1';
  if (!enabled) return undefined;
  return {
    enabled: true,
    replyWithAudio: channelVoice?.replyWithAudio ?? channels?.voice?.replyWithAudio,
  };
}

function registerAdapter(
  hub: ChannelHub,
  adapter: ChannelAdapter,
  onInbound: (message: InboundMessage) => Promise<void>,
): void {
  adapter.onMessage(onInbound);
  hub.register(adapter);
}

function createInboundHandler(
  eventBus: EventBusLike,
  sessions: SessionStore,
  defaultAgent: string,
  harness?: HarnessGatewayPort,
  slashCommands?: SlashCommandRegistry,
  hub?: ChannelHub,
  workspaceRoot?: string,
): (message: InboundMessage) => Promise<void> {
  return async (message) => {
    // Slash-command router — ADR-0023. Runs BEFORE the harness gate so
    // that a `/help` DM on a workspace whose default profile would drop
    // it as `restricted_zone` still gets an answer. Fall-through slashes
    // (unknown command) continue to the model; adapters may escape the
    // leading `/` first so downstream SDKs do not treat it as a CLI
    // slash-command (see issue #54).
    if (slashCommands && message.content.startsWith('/')) {
      const result = await slashCommands.dispatch(message.content, {
        channel: message.channel,
        sessionId: message.sessionId,
        userId: message.userId,
        threadId: message.channelThreadId ?? message.sessionId,
        isDm: message.metadata?.isDm === true,
        argsRaw: '',
        argsList: [],
      });
      if (result) {
        let sessionId = message.sessionId;
        if (result.updateSession) {
          const { agentName, reset } = result.updateSession;
          if (reset) sessionId = (await resetSession(sessions, sessionId))?.id ?? sessionId;
          if (agentName) await sessions.update(sessionId, { agentName });
        }
        if (result.reply && hub) {
          await hub.sendMessage(message.channel as ChannelType, sessionId, {
            sessionId,
            type: 'done',
            content: result.reply,
            actions: result.actions,
          });
        }
        if (result.swallow) return;
      }
    }

    if (harness?.enabled) {
      const gate = await harness.handleInbound({
        channel: message.channel,
        threadId: message.channelThreadId ?? message.sessionId,
        userId: message.userId,
        content: message.content,
        sessionId: message.sessionId,
        zoneId: typeof message.metadata?.zoneId === 'string' ? message.metadata.zoneId : undefined,
        mentionedBot: message.metadata?.mentionedBot === true,
        mentionedOther: message.metadata?.mentionedOther === true,
        metadata: message.metadata,
      });
      if (gate.decision !== 'allow') return;
    }

    const session = await sessions.get(message.sessionId);
    // Escape a fall-through leading '/' — the router didn't claim it, but
    // the Claude Agent SDK reads a leading '/' as its own CLI slash-
    // command and returns empty content (issue #54). Zero-width space is
    // invisible in the transcript. Belt-and-suspenders alongside the
    // runtime-side escape in ClaudeCodeRuntime.
    const content = await composeInboundContent(message, workspaceRoot);
    const publishedContent = content.startsWith('/') ? `\u200b${content}` : content;
    await eventBus.publish(EventSubjects.AGENT_RUN_REQUESTED, 'anvio.agent.run.requested', {
      sessionId: message.sessionId,
      userId: message.userId,
      agentId: session?.agentName ?? defaultAgent,
      content: publishedContent,
      channel: message.channel,
      detached: true,
    });
  };
}

export type { ChannelType, ChannelHubBundle };
