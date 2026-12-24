import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { buildChildEnv, type McpServerSpec } from '@anvio/core';
import { McpSdkClient } from './mcp-client.js';

export function resolvePlaceholders(value: string): string {
  return value.replace(/\$\{(\w+)\}/g, (_, name: string) => process.env[name] ?? '');
}

/** Safe base env plus the server's own `env` block; the host env is not inherited (T-047). */
export function resolveEnv(env: Record<string, string> = {}): Record<string, string> {
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    extra[key] = resolvePlaceholders(value);
  }
  return buildChildEnv(extra);
}

/** A local MCP server, run as a child process. */
export class McpStdioClient extends McpSdkClient {
  protected get label(): string {
    return this.spec.command ?? 'stdio';
  }

  protected async open(newClient: () => Client, options: RequestOptions): Promise<Client> {
    if (!this.spec.command) throw new Error('MCP stdio server has no command');
    const transport = new StdioClientTransport({
      command: this.spec.command,
      args: this.spec.args,
      env: resolveEnv(this.spec.env),
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8').trim();
      if (text) console.error(`[mcp-stdio] ${text}`);
    });
    const client = newClient();
    await client.connect(transport, options);
    return client;
  }
}

export function createMcpStdioClient(spec: McpServerSpec): McpStdioClient {
  return new McpStdioClient(spec);
}
