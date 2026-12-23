import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChannelHubPort, OutboundAttachment } from '@anvio/core';
import { MAX_ATTACHMENT_BYTES } from './attachment-file.js';
import { createHarnessToolHandlers, type OutputPortDeps } from './output-port.js';

let base: string;
let root: string;

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-send-file-'));
  root = path.join(base, 'workspace');
  await fs.mkdir(root);
});
afterEach(() => fs.rm(base, { recursive: true, force: true }));

async function put(name: string, content: string | Buffer = 'x'): Promise<void> {
  await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
  await fs.writeFile(path.join(root, name), content);
}

function setup(overrides: Partial<OutputPortDeps> = {}) {
  const sendAttachment = vi.fn(async (_c: string, _s: string, _a: OutboundAttachment) => {});
  const deps = {
    channelHub: { sendAttachment } as unknown as ChannelHubPort,
    redact: (text: string) => text.replace('secret', '[REDACTED]'),
    workspaceRoot: root,
    ...overrides,
  } as OutputPortDeps;
  const send = createHarnessToolHandlers('s1', 'telegram', deps)['anvio_channel__send_file']!;
  return { send, sendAttachment };
}

describe('anvio_channel__send_file', () => {
  it('sends binary content unchanged, with a redacted caption', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0xff, 0x00]);
    await put('artifacts/images/a.png', bytes);
    const { send, sendAttachment } = setup();

    await send({ path: 'artifacts/images/a.png', caption: 'a secret chart' });

    const [channel, session, file] = sendAttachment.mock.calls[0]!;
    expect([channel, session]).toEqual(['telegram', 's1']);
    expect(file).toMatchObject({
      filename: 'a.png',
      mimeType: 'image/png',
      caption: 'a [REDACTED] chart',
    });
    expect(Buffer.from(file.data).equals(bytes)).toBe(true);
  });

  it('accepts an absolute path inside the workspace', async () => {
    await put('report.md');
    const { send, sendAttachment } = setup();
    await send({ path: path.join(root, 'report.md') });
    expect(sendAttachment).toHaveBeenCalledOnce();
  });

  it('allows an ordinary nested folder that shares a private name', async () => {
    await put('docs/audit/summary.md');
    const { send, sendAttachment } = setup();
    await send({ path: 'docs/audit/summary.md' });
    expect(sendAttachment).toHaveBeenCalledOnce();
  });

  it.each([
    'connections/claude.json',
    'Connections/claude.json',
    'credentials/pool.json',
    'sessions/s1.json',
    'state.db-wal',
    '.env.local',
    'deploy/server.key',
    'repo/.git/config',
  ])('refuses private file %s', async (name) => {
    await put(name);
    const { send, sendAttachment } = setup();
    await expect(send({ path: name })).rejects.toThrow(/Refusing to send/);
    expect(sendAttachment).not.toHaveBeenCalled();
  });

  it('refuses a harmless-looking symlink to a private file', async () => {
    await put('connections/claude.json');
    await fs.symlink(path.join(root, 'connections/claude.json'), path.join(root, 'notes.md'));
    await expect(setup().send({ path: 'notes.md' })).rejects.toThrow(/Refusing to send/);
  });

  it('refuses paths outside the workspace, directly or through a symlink', async () => {
    await fs.writeFile(path.join(base, 'outside.txt'), 'x');
    await fs.symlink(path.join(base, 'outside.txt'), path.join(root, 'link.txt'));
    const { send } = setup();
    await expect(send({ path: '../outside.txt' })).rejects.toThrow(/escapes workspace/);
    await expect(send({ path: 'link.txt' })).rejects.toThrow(/escapes workspace/);
  });

  it('refuses missing, empty, oversized and non-file paths', async () => {
    await put('empty.txt', '');
    await put('dir/a.txt');
    await put('big.bin');
    await fs.truncate(path.join(root, 'big.bin'), MAX_ATTACHMENT_BYTES + 1);
    const { send } = setup();
    await expect(send({ path: 'nope.txt' })).rejects.toThrow(/not found/);
    await expect(send({ path: 'empty.txt' })).rejects.toThrow(/empty/);
    await expect(send({ path: 'dir' })).rejects.toThrow(/Not a file/);
    await expect(send({ path: 'big.bin' })).rejects.toThrow(/too large/);
    await expect(send({})).rejects.toThrow(/path is required/);
  });

  it('refuses an over-long caption and a missing workspace root', async () => {
    await put('a.txt');
    await expect(setup().send({ path: 'a.txt', caption: 'x'.repeat(1025) })).rejects.toThrow(
      /caption is limited/,
    );
    await expect(setup({ workspaceRoot: undefined }).send({ path: 'a.txt' })).rejects.toThrow(
      /not available/,
    );
  });
});
