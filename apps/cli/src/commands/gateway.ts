// Moved verbatim from main.ts (audit CQ-011); see main.ts for the command dispatcher.
import {
  applyMcpPreset,
  createIntegrationRegistry,
  createMcpBridge,
  listMcpPresets,
  loginMcpServer,
} from '@anvio/integrations';
import { exitOnShutdownSignals, openMcpOAuthStore, startUnifiedGateway } from '@anvio/platform';
import { FilesystemStorageProvider } from '@anvio/storage';
import {
  listTrash,
  moveToTrash,
  pruneTrash,
  restoreFromTrash,
  SkillLedger,
  Workspace,
  WORKSPACE_DIRS,
  type TrashablePrimitive,
} from '@anvio/workspace';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { gatewayPidPath, resolveWorkspacePath } from '../cli-context.js';

export async function cmdGateway(sub: string[]) {
  const action = sub[0] ?? 'help';
  const wsPath = resolveWorkspacePath();
  const port = parseInt(process.env.ANVIO_GATEWAY_PORT ?? '3001', 10);

  switch (action) {
    case 'start': {
      const foreground = sub.includes('--foreground') || sub.includes('-f');
      if (foreground) {
        const handle = await startUnifiedGateway({ workspacePath: wsPath });
        console.log(`Gateway running on port ${handle.port} (Ctrl+C to stop)`);
        exitOnShutdownSignals('gateway', () => handle.shutdown());
        return;
      }

      const pidFile = gatewayPidPath(wsPath);
      await fs.mkdir(path.dirname(pidFile), { recursive: true });
      try {
        const existing = await fs.readFile(pidFile, 'utf-8');
        process.kill(parseInt(existing.trim(), 10), 0);
        console.log(`Gateway already running (pid ${existing.trim()}). Use: anvio gateway stop`);
        return;
      } catch {
        /* not running */
      }

      // Re-spawn ourselves in --foreground mode instead of hunting for a
      // separate gateway binary. The old code required a monorepo layout
      // (apps/gateway/dist/main.js under repo root) so `anvio gateway start`
      // installed via scripts/install.sh always exited 1 with "Cannot locate
      // gateway binary" (issue #50). Using argv[1] works in every install
      // layout: monorepo, tarball, npm global, homebrew.
      const cliEntry = process.argv[1];
      if (!cliEntry) {
        console.error('Cannot determine CLI entry point for daemonization.');
        process.exit(1);
      }
      const logDir = path.join(wsPath, 'logs');
      await fs.mkdir(logDir, { recursive: true });
      const logPath = path.join(logDir, 'gateway.log');
      const out = await fs.open(logPath, 'a');
      const child = spawn(process.execPath, [cliEntry, 'gateway', 'start', '--foreground'], {
        detached: true,
        stdio: ['ignore', out.fd, out.fd],
        env: { ...process.env, ANVIO_WORKSPACE: wsPath },
      });
      child.unref();
      await out.close();
      if (child.pid) {
        await fs.writeFile(pidFile, String(child.pid), 'utf-8');
        console.log(`Gateway started (pid ${child.pid}) on port ${port}`);
        console.log(`  anvio gateway status`);
        console.log(`  anvio gateway stop`);
      }
      break;
    }
    case 'stop': {
      const pidFile = gatewayPidPath(wsPath);
      try {
        const pid = parseInt((await fs.readFile(pidFile, 'utf-8')).trim(), 10);
        process.kill(pid, 'SIGTERM');
        await fs.unlink(pidFile);
        console.log(`Gateway stopped (pid ${pid})`);
      } catch {
        console.log('Gateway is not running');
      }
      break;
    }
    case 'status': {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        const body = (await res.json()) as Record<string, unknown>;
        console.log(JSON.stringify({ ok: res.ok, port, ...body }, null, 2));
      } catch {
        console.log(JSON.stringify({ ok: false, port, error: 'Gateway not reachable' }, null, 2));
        process.exit(1);
      }
      break;
    }
    default:
      console.log(`anvio gateway — Hermes-style unified daemon

  anvio gateway start [--foreground]   Start gateway (channels + worker + API + WS)
  anvio gateway stop                     Stop background gateway
  anvio gateway status                   Health check

Environment:
  ANVIO_GATEWAY_PORT                   Default 3001
  ANVIO_WORKSPACE                      Workspace path
  storage.provider: sqlite in anvio.yaml for Hermes-style state.db sessions`);
  }
}

export async function cmdMcp(sub: string[]) {
  const action = sub[0] ?? 'list';
  const wsPath = resolveWorkspacePath();
  const storage = new FilesystemStorageProvider(wsPath);
  const registry = createIntegrationRegistry(storage);
  await registry.load();
  const oauthStore = await openMcpOAuthStore(wsPath);
  const bridge = createMcpBridge(registry, { oauthStore });

  switch (action) {
    case 'list': {
      const entries = await registry.list();
      for (const entry of entries) {
        console.log(
          `  ${entry.id} [${entry.enabled ? 'enabled' : 'disabled'}] ${entry.server.command ?? entry.server.url}`,
        );
      }
      break;
    }
    case 'test': {
      const serverId = sub[1];
      if (!serverId) {
        console.error('Usage: anvio mcp test <serverId>');
        process.exit(1);
      }
      const result = await bridge.testServer(serverId);
      console.log(JSON.stringify(result, null, 2));
      await bridge.close();
      break;
    }
    case 'health': {
      const report = await bridge.getHealthReport();
      console.log(JSON.stringify(report, null, 2));
      await bridge.close();
      break;
    }
    case 'login': {
      const serverId = sub[1];
      const entry = serverId ? await registry.get(serverId) : null;
      if (!serverId || !entry) {
        console.error(
          serverId ? `Unknown server: ${serverId}` : 'Usage: anvio mcp login <serverId>',
        );
        process.exit(1);
      }
      if (!oauthStore) {
        console.error('Set ANVIO_CONNECTION_ENCRYPTION_KEY first: it encrypts the stored login.');
        process.exit(1);
      }
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        await loginMcpServer({
          serverId,
          spec: entry.server,
          store: oauthStore,
          openUrl: (url) => {
            console.log(`Open this URL in a browser:\n\n  ${url}\n`);
            console.log(
              'Browser on another machine? It ends on a 127.0.0.1 page that does not load.\nPaste the address of that page here:',
            );
          },
          pastedUrl: new Promise((resolve) => terminal.once('line', resolve)),
        });
      } finally {
        terminal.close();
      }
      console.log(
        entry.server.auth === 'oauth'
          ? `Logged in to ${serverId}. A running gateway picks it up within 5 minutes.`
          : `Logged in to ${serverId}. Set auth: oauth on it in mcp/servers.yaml to use the login.`,
      );
      break;
    }
    case 'preset': {
      const presetAction = sub[1] ?? 'list';
      const wsPath = resolveWorkspacePath();
      switch (presetAction) {
        case 'list': {
          const presets = await listMcpPresets(wsPath);
          if (presets.length === 0) {
            console.log('No MCP presets in workspace/mcp/presets/');
            return;
          }
          for (const name of presets) console.log(`  ${name}`);
          break;
        }
        case 'apply': {
          const name = sub[2];
          if (!name) {
            console.error('Usage: anvio mcp preset apply <name>');
            process.exit(1);
          }
          const merged = await applyMcpPreset(wsPath, name);
          console.log(`Applied preset "${name}" — merged servers: ${merged.join(', ')}`);
          console.log(
            'Edit mcp/servers.yaml to set enabled: true and env values, then: anvio mcp test <serverId>',
          );
          break;
        }
        default:
          console.error('Usage: anvio mcp preset list|apply <name>');
          process.exit(1);
      }
      break;
    }
    default:
      console.error('Usage: anvio mcp list|test|health|login <id>|preset list|apply <name>');
      process.exit(1);
  }
}

export async function cmdWorkspace(sub: string[]) {
  const action = sub[0] ?? 'validate';
  const wsPath = resolveWorkspacePath();

  switch (action) {
    case 'validate': {
      const issues: string[] = [];
      try {
        await Workspace.open(wsPath);
      } catch (error) {
        issues.push(`anvio.yaml: ${error instanceof Error ? error.message : String(error)}`);
      }

      for (const dir of WORKSPACE_DIRS) {
        try {
          await fs.access(path.join(wsPath, dir));
        } catch {
          issues.push(`missing directory: ${dir}/`);
        }
      }

      const configFiles = [
        'providers/routing.yaml',
        'mcp/servers.yaml',
        'hooks/hooks.yaml',
      ] as const;
      for (const file of configFiles) {
        try {
          await fs.access(path.join(wsPath, file));
        } catch {
          issues.push(`missing config: ${file}`);
        }
      }

      if (issues.length > 0) {
        console.error(`Workspace validation failed (${wsPath}):`);
        for (const issue of issues) console.error(`  - ${issue}`);
        process.exit(1);
      }

      console.log(`Workspace OK: ${wsPath}`);
      break;
    }
    default:
      console.error('Usage: anvio workspace validate');
      process.exit(1);
  }
}

/** Skill changes go through the ledger, so `anvio skill rollback` can undo them. */
async function loggedIfSkill<T>(
  wsPath: string,
  primitive: TrashablePrimitive,
  slug: string | undefined,
  action: 'rm' | 'restore',
  apply: () => Promise<T>,
): Promise<T> {
  if (primitive !== 'skill' || !slug) return apply();
  const { result } = await new SkillLedger(wsPath).record({ slug, action, actor: 'cli' }, apply);
  return result;
}

export async function cmdTrash(sub: string[]) {
  const wsPath = resolveWorkspacePath();
  const action = sub[0] ?? 'list';

  if (action === 'list') {
    const primitive = (sub[1] as TrashablePrimitive | undefined) ?? undefined;
    const entries = await listTrash(wsPath, primitive);
    if (entries.length === 0) {
      console.log(primitive ? `No trashed ${primitive}s.` : 'Trash is empty.');
      return;
    }
    console.log('Primitive    Slug                          Deleted (UTC)             Entry');
    console.log('─'.repeat(96));
    for (const e of entries) {
      console.log(
        `${e.primitive.padEnd(12)} ${e.slug.padEnd(29)} ${new Date(e.deletedAtMs).toISOString().padEnd(24)} ${e.entryName}`,
      );
    }
    return;
  }

  if (action === 'restore') {
    const primitive = sub[1] as TrashablePrimitive | undefined;
    const entryName = sub[2];
    const force = sub.includes('--force');
    if (!primitive || !entryName) {
      console.error('Usage: anvio trash restore <primitive> <entryName> [--force]');
      process.exit(1);
    }
    try {
      const restore = () => restoreFromTrash(wsPath, primitive, entryName, { force });
      const slug = (await listTrash(wsPath, primitive)).find(
        (e) => e.entryName === entryName,
      )?.slug;
      const result = await loggedIfSkill(wsPath, primitive, slug, 'restore', restore);
      console.log(
        `Restored ${result.primitive}:${result.slug} → ${result.destPath}${result.overwritten ? ' (previous live file trashed)' : ''}`,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    return;
  }

  if (action === 'rm') {
    const primitive = sub[1] as TrashablePrimitive | undefined;
    const slug = sub[2];
    if (!primitive || !slug) {
      console.error('Usage: anvio trash rm <primitive> <slug>');
      process.exit(1);
    }
    try {
      const trash = () => moveToTrash(wsPath, primitive, slug);
      const result = await loggedIfSkill(wsPath, primitive, slug, 'rm', trash);
      console.log(`Trashed ${primitive}:${slug} → ${result.entry.path}`);
      console.log(`Restore with: ${result.restoreCommand}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
    return;
  }

  if (action === 'prune') {
    const daysIdx = sub.indexOf('--older-than');
    const olderThanDays = daysIdx >= 0 ? parseInt(sub[daysIdx + 1] ?? '30', 10) || 30 : 30;
    const dryRun = sub.includes('--dry-run');
    const result = await pruneTrash(wsPath, { olderThanDays, dryRun });
    const verb = dryRun ? 'Would remove' : 'Removed';
    console.log(
      `${verb} ${result.removed.length} of ${result.scanned} trash entries (older than ${olderThanDays}d).`,
    );
    for (const e of result.removed) {
      console.log(`  ${e.primitive}:${e.slug} (${new Date(e.deletedAtMs).toISOString()})`);
    }
    return;
  }

  console.error('Usage: anvio trash list|rm|restore|prune');
  process.exit(1);
}
