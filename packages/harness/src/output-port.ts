import { SEND_FILE_TOOL } from '@anvio/core';
import type {
  ChannelHubPort,
  ChannelType,
  HarnessOutputPort,
  SoulPolicy,
} from '@anvio/core';
import { ApprovalGate } from './approval-gate.js';
import { MAX_CAPTION_CHARS, readAttachmentFile } from './attachment-file.js';
import { formatForChannel } from './format/index.js';

export interface OutputPortDeps {
  channelHub: ChannelHubPort;
  policy: () => SoulPolicy;
  approvalGate: ApprovalGate;
  redact: (text: string) => string;
  /** Root that `sendFile` paths resolve against; without it no file can be sent. */
  workspaceRoot?: string;
}

export class HarnessOutputPortImpl implements HarnessOutputPort {
  constructor(
    private readonly sessionId: string,
    private readonly channel: ChannelType,
    private readonly deps: OutputPortDeps,
  ) {}

  async reply(_sessionId: string, text: string): Promise<void> {
    const formatted = formatForChannel(this.channel, this.deps.redact(text));
    await this.deps.channelHub.sendMessage(this.channel, this.sessionId, {
      sessionId: this.sessionId,
      type: 'done',
      content: formatted,
      metadata: { harness: true },
    });
  }

  async edit(_sessionId: string, messageId: string, text: string): Promise<void> {
    const formatted = formatForChannel(this.channel, this.deps.redact(text));
    await this.deps.channelHub.sendMessage(this.channel, this.sessionId, {
      sessionId: this.sessionId,
      type: 'message',
      content: formatted,
      metadata: { harness: true, editMessageId: messageId },
    });
  }

  async setStatus(_sessionId: string, status: string): Promise<void> {
    await this.deps.channelHub.sendProgress(this.channel, this.sessionId, {
      sessionId: this.sessionId,
      phase: status,
      status: 'running',
    });
  }

  async sendFile(_sessionId: string, path: string, caption?: string): Promise<void> {
    const { channelHub, workspaceRoot } = this.deps;
    if (!workspaceRoot || !channelHub.sendAttachment) {
      throw new Error('File attachments are not available here');
    }
    if (caption && caption.length > MAX_CAPTION_CHARS) {
      throw new Error(
        `caption is limited to ${MAX_CAPTION_CHARS} characters; send longer text with anvio_channel__reply`,
      );
    }
    const file = await readAttachmentFile(workspaceRoot, path);
    await channelHub.sendAttachment(this.channel, this.sessionId, {
      ...file,
      caption: caption ? this.deps.redact(caption) : undefined,
    });
  }

  async requestApproval(_sessionId: string, summary: string): Promise<string> {
    return this.deps.approvalGate.requestApproval(this.sessionId, this.channel, summary);
  }
}

export function createHarnessOutputPort(
  sessionId: string,
  channel: ChannelType,
  deps: OutputPortDeps,
): HarnessOutputPort {
  return new HarnessOutputPortImpl(sessionId, channel, deps);
}

export function createHarnessToolHandlers(
  sessionId: string,
  channel: ChannelType,
  deps: OutputPortDeps,
): Record<string, (args: Record<string, unknown>) => Promise<string>> {
  const port = createHarnessOutputPort(sessionId, channel, deps);
  return {
    'anvio_channel__reply': async (args) => {
      await port.reply(sessionId, String(args.text ?? ''));
      return 'ok';
    },
    'anvio_channel__edit': async (args) => {
      await port.edit(sessionId, String(args.messageId ?? ''), String(args.text ?? ''));
      return 'ok';
    },
    'anvio_channel__set_status': async (args) => {
      await port.setStatus(sessionId, String(args.status ?? 'working'));
      return 'ok';
    },
    [SEND_FILE_TOOL]: async (args) => {
      await port.sendFile(
        sessionId,
        String(args.path ?? ''),
        args.caption ? String(args.caption) : undefined,
      );
      return 'ok';
    },
    'anvio_channel__request_approval': async (args) => {
      const id = await port.requestApproval(sessionId, String(args.summary ?? ''));
      return id;
    },
  };
}

export function harnessToolDefinitions(): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}> {
  return [
    {
      name: 'anvio_channel__reply',
      description:
        'Send your answer to the user on the current channel. `text` is everything the user will see: put the complete, final answer here (full length, markdown allowed) — not a summary or status line.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    {
      name: SEND_FILE_TOOL,
      description:
        'Send a workspace file to the user on the current channel as a downloadable attachment (documents, images, audio; max 20 MB). `path` is relative to the workspace root or absolute inside it. `caption` is optional short text shown with the file.',
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' }, caption: { type: 'string' } },
        required: ['path'],
      },
    },
    {
      name: 'anvio_channel__request_approval',
      description: 'Request human approval before a mutating action',
      inputSchema: {
        type: 'object',
        properties: { summary: { type: 'string' } },
        required: ['summary'],
      },
    },
    {
      name: 'anvio_channel__edit',
      description: 'Edit a previously sent channel message',
      inputSchema: {
        type: 'object',
        properties: {
          messageId: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['messageId', 'text'],
      },
    },
    {
      name: 'anvio_channel__set_status',
      description: 'Set ephemeral status on the current channel (e.g. Slack presence)',
      inputSchema: {
        type: 'object',
        properties: { status: { type: 'string' } },
        required: ['status'],
      },
    },
  ];
}
