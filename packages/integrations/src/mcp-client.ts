import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import {
  ErrorCode,
  McpError,
  ToolListChangedNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { McpServerSpec } from '@anvio/core';
import { z } from 'zod';

export interface McpClientToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/** The tool ran and reported failure (`isError`); the connection itself is healthy. */
export class McpToolError extends Error {}

/** How long one MCP request may take, unless the server sets `timeoutSeconds`. */
export const MCP_REQUEST_TIMEOUT_MS = 30_000;
/** Progress notifications extend a call, but never past this. */
const MAX_TOTAL_TIMEOUT_MS = 10 * 60_000;
const PING_TIMEOUT_MS = 5_000;
const MAX_LIST_PAGES = 50;
/** Consecutive connection failures before calls are refused for a while. */
const FAILURES_BEFORE_BACKOFF = 3;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 60_000;

// Parsed loosely on purpose. The SDK's own schemas reject a whole page because one
// tool lacks an inputSchema, and `Client.callTool` throws away a result that does
// not match the tool's outputSchema although the call has already run.
const toolSchema = z.looseObject({
  name: z.string().min(1),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});
const toolPageSchema = z.looseObject({
  tools: z.array(z.unknown()).default([]),
  nextCursor: z.string().optional(),
});
const callResultSchema = z.looseObject({});

interface Connection {
  client: Client;
  inflight: number;
  retired: boolean;
}

/**
 * A single text part is unwrapped (and JSON-parsed when it is JSON). Throws
 * {@link McpToolError} for an `isError` result.
 */
export function unwrapCallToolResult(raw: unknown): unknown {
  const result = raw as {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  const textParts = (result.content ?? [])
    .filter((part) => part.type === 'text' && part.text)
    .map((part) => part.text!);

  if (result.isError) {
    throw new McpToolError(textParts.join('\n') || 'MCP tool reported an error without a message');
  }

  if (textParts.length === 1) {
    try {
      return JSON.parse(textParts[0]!);
    } catch {
      return textParts[0];
    }
  }
  if (result.structuredContent !== undefined && textParts.length === 0) {
    return result.structuredContent;
  }
  return { content: result.content, isError: result.isError };
}

/**
 * One MCP server reached through the official SDK client (ADR-0042).
 *
 * It connects on first use and reconnects on the next use after a failure; there
 * is no background task per server. An error the server answered with leaves the
 * connection alone. A lost connection never repeats a call by itself, because the
 * server may have run it, except when it refused the call for an expired session.
 */
export abstract class McpSdkClient {
  /** Called when the tool list may have changed: the server said so, or it reconnected. */
  onToolsChanged?: () => void;

  private connection: Connection | undefined;
  private connecting: Promise<Connection> | undefined;
  private epoch = 0;
  private everConnected = false;
  /** The connection the tools were last listed on. */
  private listedOn: Client | undefined;
  private restartCount = 0;
  private failures = 0;
  private retryAt = 0;
  private lastError = '';

  constructor(protected readonly spec: McpServerSpec) {}

  /** Short name for logs. */
  protected abstract readonly label: string;

  /** Connect a client made by `newClient` over this server's transport. */
  protected abstract open(newClient: () => Client, options: RequestOptions): Promise<Client>;

  async start(): Promise<void> {
    await this.connected();
  }

  listTools(): Promise<McpClientToolDescriptor[]> {
    return this.run(async (client, options) => {
      this.listedOn = client;
      const tools: McpClientToolDescriptor[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const params = cursor === undefined ? {} : { cursor };
        const result = await client.request(
          { method: 'tools/list', params },
          toolPageSchema,
          options,
        );
        for (const raw of result.tools) {
          const tool = toolSchema.safeParse(raw);
          if (tool.success) tools.push(tool.data);
          else console.error(`[mcp] ${this.label}: skipped a malformed tool in tools/list`);
        }
        cursor = result.nextCursor;
        if (!cursor || seen.has(cursor)) return tools;
        seen.add(cursor);
      }
      console.error(`[mcp] ${this.label}: tools/list stopped after ${MAX_LIST_PAGES} pages`);
      return tools;
    });
  }

  callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.run(async (client, options) => {
      // Only a call signals a reconnect. If listing did, a server that dies after
      // every listing would be listed again for ever.
      if (this.listedOn && this.listedOn !== client) {
        this.listedOn = client;
        this.onToolsChanged?.();
      }
      return unwrapCallToolResult(
        await client.request(
          { method: 'tools/call', params: { name, arguments: args } },
          callResultSchema,
          {
            ...options,
            // Asking for progress is what lets a slow but living call go on.
            onprogress: () => {},
            resetTimeoutOnProgress: true,
            maxTotalTimeout: Math.max(MAX_TOTAL_TIMEOUT_MS, this.timeoutMs),
          },
        ),
      );
    });
  }

  getRestartCount(): number {
    return this.restartCount;
  }

  isConnected(): boolean {
    return this.connection !== undefined;
  }

  async close(): Promise<void> {
    this.epoch += 1;
    this.restartCount = 0;
    this.failures = 0;
    this.retryAt = 0;
    const { connection, connecting } = this;
    this.connection = undefined;
    // A connect still under way sees the new epoch and closes what it opened.
    await connecting?.catch(() => undefined);
    await connection?.client.close();
  }

  /** Drop the connection so the next request opens a fresh one. */
  invalidate(): void {
    this.close().catch((error: unknown) => this.log(error));
  }

  private get timeoutMs(): number {
    return this.spec.timeoutSeconds ? this.spec.timeoutSeconds * 1000 : MCP_REQUEST_TIMEOUT_MS;
  }

  private connected(): Promise<Connection> {
    if (this.connection) return Promise.resolve(this.connection);
    if (this.connecting) return this.connecting;
    const wait = this.retryAt - Date.now();
    if (wait > 0) {
      return Promise.reject(
        new Error(
          `MCP server unavailable after ${this.failures} failed attempts; next attempt in ${Math.ceil(wait / 1000)}s. Last error: ${this.lastError}`,
        ),
      );
    }
    const connecting = this.connect().finally(() => {
      if (this.connecting === connecting) this.connecting = undefined;
    });
    this.connecting = connecting;
    return connecting;
  }

  private async connect(): Promise<Connection> {
    const epoch = this.epoch;
    let client: Client;
    try {
      client = await this.open(() => this.newClient(), { timeout: this.timeoutMs });
    } catch (error) {
      throw this.failed(error);
    }
    if (epoch !== this.epoch) {
      await client.close();
      throw new Error('MCP client was closed');
    }
    const connection: Connection = { client, inflight: 0, retired: false };
    client.onclose = () => {
      if (this.connection === connection) this.connection = undefined;
    };
    this.connection = connection;
    if (this.everConnected) {
      this.restartCount += 1;
    }
    this.everConnected = true;
    return connection;
  }

  private newClient(): Client {
    const client = new Client({ name: 'anvio', version: '1.0.0' }, { capabilities: {} });
    client.onerror = (error) => this.log(error);
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => this.onToolsChanged?.());
    return client;
  }

  private async run<T>(
    operation: (client: Client, options: RequestOptions) => Promise<T>,
    retried = false,
  ): Promise<T> {
    const connection = await this.connected();
    connection.inflight += 1;
    try {
      const result = await operation(connection.client, { timeout: this.timeoutMs });
      this.failures = 0;
      return result;
    } catch (error) {
      if (await this.serverAnswers(error, connection)) {
        this.failures = 0;
        throw error;
      }
      this.retire(connection);
      if (!retried && error instanceof StreamableHTTPError && error.code === 404) {
        // The session is gone, so the server cannot have run the request.
        return await this.run(operation, true);
      }
      throw this.failed(error);
    } finally {
      connection.inflight -= 1;
      if (connection.retired) this.retire(connection);
    }
  }

  /** Whether the connection survives this error. */
  private async serverAnswers(error: unknown, connection: Connection): Promise<boolean> {
    if (error instanceof McpToolError) return true;
    if (!(error instanceof McpError)) return false;
    if (isTimeout(error)) {
      // A slow tool and a hung server look the same until something else is asked.
      return connection.client.ping({ timeout: PING_TIMEOUT_MS }).then(
        () => true,
        () => false,
      );
    }
    // Servers use the SDK's ConnectionClosed code for errors of their own as well.
    return error.code !== ErrorCode.ConnectionClosed || this.connection === connection;
  }

  /** Stop using a connection, and close it once no other call depends on it. */
  private retire(connection: Connection): void {
    connection.retired = true;
    if (this.connection === connection) this.connection = undefined;
    if (connection.inflight > 0) return;
    connection.client.close().catch((error: unknown) => this.log(error));
  }

  private failed(error: unknown): Error {
    const described = describeError(error);
    this.lastError = described.message;
    this.failures += 1;
    const excess = this.failures - FAILURES_BEFORE_BACKOFF;
    if (excess >= 0) {
      this.retryAt = Date.now() + Math.min(BACKOFF_BASE_MS * 2 ** excess, BACKOFF_MAX_MS);
    }
    return described;
  }

  private log(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[mcp] ${this.label}: ${message.slice(0, 300)}`);
  }
}

function isTimeout(error: McpError): boolean {
  const data = error.data as object | null | undefined;
  return (
    error.code === ErrorCode.RequestTimeout &&
    typeof data === 'object' &&
    data !== null &&
    ('timeout' in data || 'maxTotalTimeout' in data)
  );
}

function describeError(error: unknown): Error {
  if (error instanceof StreamableHTTPError || error instanceof SseError) {
    const body = error.message.replace(
      /^(Streamable HTTP error|SSE error): (Error POSTing to endpoint: )?/,
      '',
    );
    const status = error.code && error.code > 0 ? ` ${error.code}` : '';
    return new Error(`MCP HTTP${status}${body ? `: ${body.slice(0, 200)}` : ''}`, { cause: error });
  }
  return error instanceof Error ? error : new Error(String(error));
}
