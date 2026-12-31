import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { InboundMessage } from '@anvio/core';

/** Relative to the workspace root, where the agent's file tools can read it. */
const INBOUND_DIR = 'artifacts/inbound';
const MAX_NAME_CHARS = 80;
const MAX_QUOTE_CHARS = 4000;

/**
 * What the agent reads for a message: who sent it, the quoted message, the text, and one line per
 * attached file. Files are fetched and saved here, so call this only once the sender
 * has passed the harness gate.
 */
export async function composeInboundContent(
  message: InboundMessage,
  workspaceRoot?: string,
): Promise<string> {
  const parts: string[] = [];
  const sender = await message.describeSender?.();
  // People choose their own names; one must not be able to add lines or close the bracket.
  if (sender) parts.push(`[From ${sender.replace(/[[\]\s]+/g, ' ').slice(0, MAX_NAME_CHARS)}]`);
  if (message.quoted) {
    const { from, text } = message.quoted;
    const shown = text.length > MAX_QUOTE_CHARS ? `${text.slice(0, MAX_QUOTE_CHARS)}…` : text;
    const lines = shown.split('\n').map((line) => `> ${line}`);
    parts.push([`[In reply to a message from ${from}:]`, ...lines].join('\n'));
  }
  if (message.content) parts.push(message.content);
  for (const file of message.files ?? []) {
    const name = safeFileName(file.filename);
    try {
      if (!workspaceRoot) throw new Error('no workspace to save it in');
      const relative = path.posix.join(
        INBOUND_DIR,
        safeFileName(message.sessionId),
        `${Date.now()}-${randomUUID().slice(0, 8)}-${name}`,
      );
      const target = path.join(workspaceRoot, relative);
      const data = await file.load();
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, data, { mode: 0o600, flag: 'wx' });
      parts.push(`[Attached file: ${relative} (${data.byteLength} bytes)]`);
    } catch (error) {
      console.warn(
        `[${message.channel}] could not receive a file:`,
        error instanceof Error ? error.message : error,
      );
      parts.push(`[Attached file ${name} could not be received. Tell the user.]`);
    }
  }
  return parts.join('\n\n');
}

/** The sender picks the name; it must not leave the folder or carry text into the prompt. */
function safeFileName(name: string): string {
  const cleaned = path
    .basename(name)
    .replace(/[^\w.-]+/g, '_')
    .replace(/^\.+/, '');
  return cleaned.slice(-MAX_NAME_CHARS) || 'file';
}
