import type { ModelToolDefinition } from '@anvio/core';
import type { McpBridge } from './mcp-bridge.js';
import {
  loadMcpToolCatalog,
  type McpServerCatalogEntry,
  type McpToolPort,
} from './mcp-tool-port.js';

/** A server that announces several changes at once causes one reload. */
const CHANGE_DEBOUNCE_MS = 500;
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;

export interface McpCatalogSyncOptions {
  bridge: McpBridge;
  port: McpToolPort;
  /** The enabled servers, read again on every load. */
  listServers: () => Promise<McpServerCatalogEntry[]>;
  debounceMs?: number;
  retryBaseMs?: number;
}

/**
 * Keeps the tools agents see in step with the MCP servers (ADR-0042): reloads a
 * server that announces `tools/list_changed` or reconnects, and keeps trying one
 * that could not be listed, so a server that was down at boot appears later.
 */
export class McpCatalogSync {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly attempts = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;

  constructor(private readonly options: McpCatalogSyncOptions) {
    options.bridge.onToolsChanged = (serverId) =>
      this.schedule(serverId, options.debounceMs ?? CHANGE_DEBOUNCE_MS);
  }

  /** Load every enabled server; the catalog is replaced as a whole. */
  loadAll(): Promise<{ names: string[]; definitions: ModelToolDefinition[] }> {
    return this.serial(async () => {
      const { bridge, port, listServers } = this.options;
      const servers = await listServers();
      const catalog = await loadMcpToolCatalog(bridge, servers);
      port.setCatalog(catalog);
      const ids = new Set(servers.map((server) => server.id));
      for (const id of this.attempts.keys()) if (!ids.has(id)) this.attempts.delete(id);
      for (const id of ids) this.retryIfFailed(id);
      return catalog;
    });
  }

  stop(): void {
    this.stopped = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private schedule(serverId: string, delayMs: number): void {
    if (this.stopped) return;
    clearTimeout(this.timers.get(serverId));
    const timer = setTimeout(() => {
      this.timers.delete(serverId);
      this.serial(() => this.reload(serverId)).catch((error: unknown) => {
        console.error(`[mcp] reloading tools of ${serverId} failed:`, error);
      });
    }, delayMs);
    timer.unref?.();
    this.timers.set(serverId, timer);
  }

  private async reload(serverId: string): Promise<void> {
    if (this.stopped) return;
    const { bridge, port, listServers } = this.options;
    const server = (await listServers()).find((entry) => entry.id === serverId);
    if (!server) return;
    const catalog = await loadMcpToolCatalog(bridge, [server]);
    // A server that is briefly away keeps its tools; calling one reconnects it.
    if (!this.retryIfFailed(serverId)) port.setServerCatalog(serverId, catalog);
  }

  private retryIfFailed(serverId: string): boolean {
    if (!this.options.bridge.getListError(serverId)) {
      this.attempts.delete(serverId);
      return false;
    }
    const attempt = this.attempts.get(serverId) ?? 0;
    this.attempts.set(serverId, attempt + 1);
    const base = this.options.retryBaseMs ?? RETRY_BASE_MS;
    this.schedule(serverId, Math.min(base * 2 ** attempt, RETRY_MAX_MS));
    return true;
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
