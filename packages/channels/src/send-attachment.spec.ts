import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChannelAdapter, OutboundAttachment, SessionStore } from '@anvio/core';
import { ChannelHub } from './channel-hub.js';
import { DiscordChannel } from './discord.js';
import { SlackChannel } from './slack.js';
import { TelegramChannel } from './telegram.js';
import { WhatsAppChannel } from './whatsapp.js';

interface Request {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

const report: OutboundAttachment = {
  filename: 'report.md',
  mimeType: 'text/markdown',
  data: new TextEncoder().encode('# Hi'),
  caption: 'Weekly report',
};

function stubFetch(...replies: Array<{ status?: number; json?: unknown }>): Request[] {
  const requests: Request[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body,
      });
      const reply = replies[requests.length - 1] ?? {};
      return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
    }),
  );
  return requests;
}

function options(metadata: Record<string, unknown> | null) {
  return {
    botToken: 'tok',
    appToken: 'app',
    accessToken: 'tok',
    phoneNumberId: '99',
    verifyToken: 'v',
    sessionBridge: {} as never,
    sessions: {
      get: async () => (metadata ? { id: 's1', metadata } : null),
    } as unknown as SessionStore,
  };
}

async function filePart(form: FormData, name: string) {
  const file = form.get(name) as File;
  return { name: file.name, type: file.type, text: await file.text() };
}

afterEach(() => vi.unstubAllGlobals());

describe('sendAttachment', () => {
  it('Telegram uploads a document to the chat and topic', async () => {
    const requests = stubFetch({ json: { ok: true, result: {} } });
    const channel = new TelegramChannel(options({ telegram: { chatId: 42, messageThreadId: 7 } }));
    await channel.sendAttachment('s1', report);

    const form = requests[0]!.body as FormData;
    expect(requests[0]!.url).toMatch(/\/sendDocument$/);
    expect(form.get('chat_id')).toBe('42');
    expect(form.get('message_thread_id')).toBe('7');
    expect(form.get('caption')).toBe('Weekly report');
    expect(await filePart(form, 'document')).toMatchObject({ name: 'report.md', text: '# Hi' });
  });

  it('Telegram surfaces an API error', async () => {
    stubFetch({ json: { ok: false, description: 'Forbidden: bot was blocked' } });
    const channel = new TelegramChannel(options({ telegram: { chatId: 42 } }));
    await expect(channel.sendAttachment('s1', report)).rejects.toThrow(/blocked/);
  });

  it('Slack requests a URL, uploads, then shares into the thread', async () => {
    const requests = stubFetch(
      { json: { ok: true, upload_url: 'https://files.slack.test/up', file_id: 'F1' } },
      {},
      { json: { ok: true } },
    );
    const channel = new SlackChannel(options({ slack: { channelId: 'C1', threadTs: '1.2' } }));
    await channel.sendAttachment('s1', report);

    expect(String(requests[0]!.body)).toBe('filename=report.md&length=4');
    expect(requests[1]!.url).toBe('https://files.slack.test/up');
    expect(requests[1]!.headers.Authorization).toBeUndefined();
    expect(await (requests[1]!.body as Blob).text()).toBe('# Hi');
    expect(JSON.parse(requests[2]!.body as string)).toEqual({
      files: [{ id: 'F1', title: 'report.md' }],
      channel_id: 'C1',
      thread_ts: '1.2',
      initial_comment: 'Weekly report',
    });
  });

  it('Slack names the missing scope and stops before uploading', async () => {
    const requests = stubFetch({ json: { ok: false, error: 'missing_scope' } });
    const channel = new SlackChannel(options({ slack: { channelId: 'C1' } }));
    await expect(channel.sendAttachment('s1', report)).rejects.toThrow(/missing_scope/);
    expect(requests).toHaveLength(1);
  });

  it('Discord posts a multipart message without a JSON content type', async () => {
    const requests = stubFetch({});
    const channel = new DiscordChannel(options({ discord: { channelId: '5' } }));
    await channel.sendAttachment('s1', report);

    const form = requests[0]!.body as FormData;
    expect(requests[0]!.url).toMatch(/\/channels\/5\/messages$/);
    expect(requests[0]!.headers['Content-Type']).toBeUndefined();
    expect(JSON.parse(form.get('payload_json') as string)).toEqual({
      content: 'Weekly report',
      attachments: [{ id: 0, filename: 'report.md' }],
    });
    expect(await filePart(form, 'files[0]')).toMatchObject({ name: 'report.md', text: '# Hi' });
  });

  it('WhatsApp sends Markdown as a text/plain document under its own name', async () => {
    const requests = stubFetch({ json: { id: 'M1' } }, {});
    const channel = new WhatsAppChannel(options({ whatsapp: { waId: '62800' } }));
    await channel.sendAttachment('s1', report);

    const form = requests[0]!.body as FormData;
    expect(form.get('type')).toBe('text/plain');
    expect(await filePart(form, 'file')).toMatchObject({ name: 'report.md', text: '# Hi' });
    expect(JSON.parse(requests[1]!.body as string)).toMatchObject({
      to: '62800',
      type: 'document',
      document: { id: 'M1', filename: 'report.md', caption: 'Weekly report' },
    });
  });

  it('WhatsApp sends an audio caption as a separate text', async () => {
    const requests = stubFetch({ json: { id: 'M1' } }, {}, {});
    const channel = new WhatsAppChannel(options({ whatsapp: { waId: '62800' } }));
    await channel.sendAttachment('s1', { ...report, filename: 'a.mp3', mimeType: 'audio/mpeg' });

    expect(JSON.parse(requests[1]!.body as string).audio).toEqual({ id: 'M1' });
    expect(JSON.parse(requests[2]!.body as string).text).toEqual({ body: 'Weekly report' });
  });

  it('throws instead of dropping the file when the session has no target', async () => {
    stubFetch();
    for (const Channel of [TelegramChannel, SlackChannel, DiscordChannel, WhatsAppChannel]) {
      await expect(new Channel(options(null)).sendAttachment('s1', report)).rejects.toThrow(/^No /);
    }
  });

  it('the hub fails for channels without file support', async () => {
    const hub = new ChannelHub();
    hub.register({ channelType: 'cli' } as ChannelAdapter);
    await expect(hub.sendAttachment('cli', 's1', report)).rejects.toThrow(/does not support/);
    await expect(hub.sendAttachment('email', 's1', report)).rejects.toThrow(/does not support/);
  });
});
