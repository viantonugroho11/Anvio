import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { McpServerSpec } from '@anvio/core';
import { McpSdkClient } from './mcp-client.js';
import { resolvePlaceholders } from './mcp-stdio-client.js';

export interface McpHttpClientOptions {
  fetch?: typeof fetch;
  /** Makes the OAuth provider for one connection; rejects when nobody has logged in yet. */
  authProvider?: () => Promise<OAuthClientProvider>;
}

export function resolveHeaders(spec: McpServerSpec): Record<string, string> {
  return Object.fromEntries(
    Object.entries(spec.headers ?? {}).map(([key, value]) => [key, resolvePlaceholders(value)]),
  );
}

/**
 * A remote MCP server (ADR-0037). Speaks Streamable HTTP and falls back to the
 * legacy HTTP+SSE transport when the endpoint rejects the first POST with a 4xx.
 */
export class McpHttpClient extends McpSdkClient {
  constructor(
    spec: McpServerSpec,
    private readonly options: McpHttpClientOptions = {},
  ) {
    super(spec);
    if (!spec.url) throw new Error('MCP http server has no url');
  }

  protected get label(): string {
    return new URL(this.spec.url!).host;
  }

  protected async open(newClient: () => Client, request: RequestOptions): Promise<Client> {
    const url = new URL(this.spec.url!);
    const common = {
      requestInit: { headers: resolveHeaders(this.spec) },
      authProvider: await this.options.authProvider?.(),
      fetch: this.options.fetch,
    };
    try {
      const client = newClient();
      await client.connect(
        new StreamableHTTPClientTransport(url, {
          ...common,
          // The stream that carries tools/list_changed: keep trying longer than the default 2.
          reconnectionOptions: {
            initialReconnectionDelay: 1_000,
            maxReconnectionDelay: 60_000,
            reconnectionDelayGrowFactor: 2,
            maxRetries: 10,
          },
        }),
        request,
      );
      return client;
    } catch (error) {
      if (!isLegacyServer(error)) throw error;
    }
    const client = newClient();
    await client.connect(new SSEClientTransport(url, common), request);
    return client;
  }
}

function isLegacyServer(error: unknown): boolean {
  if (!(error instanceof StreamableHTTPError)) return false;
  const status = error.code ?? 0;
  return status >= 400 && status < 500 && status !== 401 && status !== 403;
}

export function createMcpHttpClient(
  spec: McpServerSpec,
  options?: McpHttpClientOptions,
): McpHttpClient {
  return new McpHttpClient(spec, options);
}
