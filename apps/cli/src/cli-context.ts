// Moved verbatim from main.ts (audit CQ-011); see main.ts for the command dispatcher.
import { createPlatform, exitOnShutdownSignals, runShutdownSteps } from '@anvio/platform';
import { Workspace } from '@anvio/workspace';
import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function getPlatform() {
  const wsPath = resolveWorkspacePath();
  // One-shot CLI commands must not start inbound channel pollers — a
  // long-poll against Telegram from `anvio run` races the gateway for the
  // same getUpdates and silently drops messages (issue #48). The gateway
  // and worker entrypoints opt back in via their own createPlatform calls.
  const platform = await createPlatform({ workspacePath: wsPath, startChannels: false });
  registerShutdownOnExit(platform.shutdown);
  return platform;
}

let shutdownRegistered = false;

export function registerShutdownOnExit(shutdown: () => Promise<void>): void {
  if (shutdownRegistered) return;
  shutdownRegistered = true;
  // `beforeExit` fires when the event loop drains on its own; signals used to call
  // process.exit right after *starting* the async shutdown, so it never finished
  // (audit CQ-015). Now the exit waits for it, capped by a timeout.
  process.once('beforeExit', () => {
    void shutdown().catch((error: unknown) => {
      console.error('[cli] shutdown failed:', error instanceof Error ? error.message : error);
    });
  });
  exitOnShutdownSignals(
    'cli',
    () => runShutdownSteps('cli', [{ name: 'platform', run: shutdown }], 5_000),
    {
      SIGINT: 130,
      SIGTERM: 143,
    },
  );
}

/** Reads a secret piped on stdin, so it never appears in argv. */
export async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf-8');
}

export function gatewayPidPath(wsPath: string): string {
  return path.join(wsPath, '.gateway', 'gateway.pid');
}

/** Global default workspace: `$ANVIO_HOME/workspace`, else `~/.anvio/workspace`. */
export function defaultWorkspacePath(): string {
  const home = process.env.ANVIO_HOME ?? path.join(os.homedir(), '.anvio');
  return path.join(home, 'workspace');
}

/**
 * Workspace lookup, most explicit first:
 *  1. `ANVIO_WORKSPACE`;
 *  2. `./workspace` when it is a workspace (a repo clone, a project folder);
 *  3. the global default, so an installed `anvio` works from any directory.
 */
export function resolveWorkspacePath(): string {
  if (process.env.ANVIO_WORKSPACE) return process.env.ANVIO_WORKSPACE;
  const local = path.resolve(process.cwd(), 'workspace');
  if (existsSync(path.join(local, 'anvio.yaml'))) return local;
  return defaultWorkspacePath();
}

/**
 * First run of an installed CLI: create the global default workspace with a
 * starter agent instead of failing on a missing directory. Only the default
 * location is created implicitly; an explicit path must already exist.
 */
export async function ensureDefaultWorkspace(wsPath: string): Promise<void> {
  if (wsPath !== defaultWorkspacePath()) return;
  if (existsSync(path.join(wsPath, 'anvio.yaml'))) return;
  await Workspace.init(wsPath);
  await writeStarterAgent(wsPath);
  console.error(`[anvio] Created workspace at ${wsPath} with a starter agent "assistant".`);
}

const STARTER_PERSONA = `---
name: assistant
description: Concise general-purpose assistant
version: "1.0.0"
---

You are a concise, helpful assistant. Answer directly, say when you are unsure,
and ask a short clarifying question when a request is ambiguous.
`;

const STARTER_AGENT = `---
persona: assistant
description: General-purpose assistant
model:
  provider: anthropic
  model: claude-sonnet-5
---

General-purpose starter agent created by \`anvio init\`. Edit freely.
`;

/** Write the starter agent + persona into an empty workspace. Returns true when written. */
export async function writeStarterAgent(root: string): Promise<boolean> {
  const agentsDir = path.join(root, 'agents');
  const existing = existsSync(agentsDir)
    ? (await readdir(agentsDir)).filter((f) => f.endsWith('.md') || f.endsWith('.yaml'))
    : [];
  if (existing.length > 0) return false;
  await mkdir(agentsDir, { recursive: true });
  await mkdir(path.join(root, 'personas'), { recursive: true });
  const personaFile = path.join(root, 'personas', 'assistant.md');
  if (!existsSync(personaFile)) await writeFile(personaFile, STARTER_PERSONA);
  await writeFile(path.join(agentsDir, 'assistant.md'), STARTER_AGENT);
  return true;
}
