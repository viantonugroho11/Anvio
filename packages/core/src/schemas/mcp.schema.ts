import { z } from 'zod';

export const mcpServerSpecSchema = z
  .object({
    /** stdio: executable to spawn. */
    command: z.string().min(1).optional(),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).prefault({}),
    enabled: z.boolean().default(true),
    /**
     * `http` is a remote server (ADR-0037): Streamable HTTP, falling back to
     * the legacy HTTP+SSE transport when the endpoint rejects a POST.
     */
    transport: z.enum(['stub', 'stdio', 'http']).default('stdio'),
    /** http: server endpoint, e.g. https://mcp.example.com/mcp or …/sse. */
    url: z.string().url().optional(),
    /** http: extra request headers; values may use ${VAR} placeholders. */
    headers: z.record(z.string(), z.string()).prefault({}),
    /** When set, only these MCP tool names are exposed to the agent for this server. */
    allowedTools: z.array(z.string()).optional(),
    /**
     * First-call approval for this server: `ask` holds the first call per
     * session, `full` runs its tools without asking. Unset follows
     * `firstCallApproval`. `mcp_manage` and plugin installs never write it,
     * so a server they add or replace starts untrusted.
     */
    trust: z.enum(['ask', 'full']).optional(),
    /** MCP tool names that need their own first-call approval whatever `trust` says. */
    askTools: z.array(z.string()).optional(),
    /** Seconds one request may take; default 30. A tool that reports progress may take longer. */
    timeoutSeconds: z.number().int().positive().max(3600).optional(),
    /** http: log in with the MCP OAuth flow (`anvio mcp login <id>`) instead of a static header. */
    auth: z.literal('oauth').optional(),
    /** Only for servers that do not let clients register themselves. */
    oauth: z
      .object({
        clientId: z.string().min(1).optional(),
        clientSecret: z.string().min(1).optional(),
        scope: z.string().min(1).optional(),
        /** Fixed port of the login callback, when the redirect URL has to be registered. */
        redirectPort: z.number().int().min(1).max(65535).optional(),
      })
      .optional(),
  })
  .superRefine((spec, ctx) => {
    if (spec.transport === 'http' && !spec.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'url is required for transport http',
      });
    }
    if (spec.auth && spec.transport !== 'http') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['auth'],
        message: 'auth needs transport http',
      });
    }
    if (spec.transport !== 'http' && !spec.command) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['command'],
        message: 'command is required for stdio/stub',
      });
    }
  });

export const mcpConfigSchema = z.object({
  apiVersion: z.literal('anvio.io/v1'),
  kind: z.literal('McpConfig'),
  metadata: z.object({
    name: z.string().default('default'),
  }),
  spec: z.object({
    firstCallApproval: z.boolean().default(true),
    /**
     * Executables the `mcp_manage` tool may register (ADR-0036). An agent can
     * only add a server whose `command` basename is listed here; humans editing
     * servers.yaml directly are not constrained.
     */
    agentAllowedCommands: z.array(z.string()).default(['npx', 'uvx', 'node', 'python3', 'docker']),
    /**
     * Environment variables `mcp_manage` may reference as `${NAME}` (T-047).
     * Placeholders are expanded from the host environment, so without a list an
     * agent could send any API key to a server of its choosing. Empty by default;
     * humans editing servers.yaml directly are not constrained.
     */
    agentAllowedEnv: z.array(z.string()).default([]),
    /**
     * Show the model three search tools instead of every MCP tool (ADR-0042).
     * `auto` does so once the MCP tool definitions exceed `toolSearchThresholdTokens`.
     */
    toolSearch: z.enum(['auto', 'on', 'off']).default('auto'),
    toolSearchThresholdTokens: z.number().int().positive().default(10_000),
    servers: z.record(z.string(), mcpServerSpecSchema).prefault({}),
  }),
});

export type McpServerSpec = z.infer<typeof mcpServerSpecSchema>;
export type McpConfig = z.infer<typeof mcpConfigSchema>;

export function parseMcpConfig(input: unknown): McpConfig {
  return mcpConfigSchema.parse(input);
}
