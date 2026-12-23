import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveRealInsideRoot, type OutboundAttachment } from '@anvio/core';

/** Upper bound across channels; a platform with a lower limit reports its own error. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
/** Telegram's caption limit (1024) is the lowest of the supported channels. */
export const MAX_CAPTION_CHARS = 1024;

/**
 * Top-level workspace directories holding credentials, transcripts or gateway state.
 * A file leaves the machine unredacted, so a model talked into sending one of these
 * must be refused here. Only the top level counts: `docs/audit/x.md` is a normal file.
 */
const PRIVATE_DIRS = new Set([
  'connections',
  'credentials',
  'sessions',
  'audit',
  'harness',
  '.gateway',
]);
const PRIVATE_FILES = /^(\.env.*|state\.db.*|.*\.(pem|key))$/i;

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Read a workspace file a model asked to send, refusing anything private or too large. */
export async function readAttachmentFile(
  workspaceRoot: string,
  requestedPath: string,
): Promise<OutboundAttachment> {
  if (!requestedPath.trim()) throw new Error('path is required');
  const resolved = await resolveRealInsideRoot(workspaceRoot, requestedPath);

  let realPath: string;
  try {
    realPath = await fs.realpath(resolved);
  } catch {
    throw new Error(`File not found: ${requestedPath}`);
  }

  // Both names are checked: a symlink can point at a private file, or be one.
  const realRoot = await fs.realpath(workspaceRoot);
  const names = [
    path.relative(realRoot, realPath),
    path.relative(path.resolve(workspaceRoot), resolved),
  ];
  if (names.some(isPrivatePath)) {
    throw new Error(`Refusing to send ${requestedPath}: it holds credentials or private state`);
  }

  const stat = await fs.stat(realPath);
  if (!stat.isFile()) throw new Error(`Not a file: ${requestedPath}`);
  if (stat.size === 0) throw new Error(`File is empty: ${requestedPath}`);
  if (stat.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `File is too large to send: ${stat.size} bytes, limit ${MAX_ATTACHMENT_BYTES} bytes`,
    );
  }

  const filename = path.basename(resolved);
  return {
    filename,
    mimeType: MIME_TYPES[path.extname(filename).toLowerCase()] ?? 'application/octet-stream',
    data: await fs.readFile(realPath),
  };
}

function isPrivatePath(relativePath: string): boolean {
  const parts = relativePath.split(path.sep);
  return (
    PRIVATE_DIRS.has((parts[0] ?? '').toLowerCase()) ||
    parts.some((part) => part.toLowerCase() === '.git') ||
    PRIVATE_FILES.test(parts[parts.length - 1] ?? '')
  );
}
