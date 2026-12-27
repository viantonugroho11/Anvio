import { z } from 'zod';

export const authConfigSchema = z.object({
  enabled: z.boolean().default(false),
  provider: z.enum(['none', 'oauth2', 'jwt']).default('none'),
  oauth2: z
    .object({
      clientId: z.string().optional(),
      clientSecret: z.string().optional(),
      issuer: z.string().optional(),
    })
    .optional(),
});

export const storageConfigSchema = z.object({
  provider: z.enum(['filesystem', 'sqlite', 'postgresql', 's3']).default('filesystem'),
  basePath: z.string().default('.'),
  connectionString: z.string().optional(),
  s3: z
    .object({
      endpoint: z.string().optional(),
      bucket: z.string().optional(),
      accessKey: z.string().optional(),
      secretKey: z.string().optional(),
    })
    .optional(),
});

export const memoryConfigSchema = z.object({
  provider: z
    .enum(['filesystem', 'sqlite', 'postgresql', 'qdrant', 'redis', 'honcho', 'gbrain'])
    .default('filesystem'),
  basePath: z.string().default('memory'),
  /** Used when provider is 'gbrain': MCP stdio server exposing MEMORY_VERBS v1. */
  gbrain: z
    .object({
      command: z.string().min(1).default('gbrain'),
      /** Defaults to `serve --surface verbs`, or full `serve` when episodic is on. */
      args: z.array(z.string()).optional(),
      env: z.record(z.string(), z.string()).prefault({}),
      recallLimit: z.number().int().positive().default(5),
      budgetTokens: z.number().int().positive().optional(),
      /**
       * ADR 0035: also write each session's turns as a gbrain timeline page
       * (`anvio/sessions/<id>`). Needs the full operation surface; off by default
       * because full turns leave the filesystem.
       */
      episodic: z.boolean().default(false),
    })
    .optional(),
  fts: z.boolean().default(false),
  maxShortTermMessages: z.number().int().min(0).default(0),
  summarizeOnOverflow: z.boolean().default(true),
  /** Characters of learned user facts in every system prompt (ADR-0041); 0 leaves them out. */
  userCharLimit: z.number().int().min(0).default(1375),
  /** The same for learned facts about the user's environment and projects. */
  memoryCharLimit: z.number().int().min(0).default(2200),
});

/** Token-based summarizing of long chats (ADR-0043). */
export const compactionConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /** Share of the context window that starts a compaction; at least 0.75 below 512K windows. */
  threshold: z.number().min(0.1).max(0.95).default(0.5),
  /** Absolute cap on that trigger, in tokens. The lower of the two applies. */
  thresholdTokens: z.number().int().min(1000).optional(),
  /** Context window for models Anvio has no data on. */
  defaultContextWindow: z.number().int().min(4000).default(128_000),
  /** Write the summary after a reply, before it is needed, so nobody waits for it. */
  prepareAhead: z.boolean().default(true),
});

export const learningConfigSchema = z.object({
  /** User turns in a session before its memory is reviewed (ADR-0041); 0 keeps to simple patterns. */
  memoryReviewInterval: z.number().int().min(0).default(10),
  /** Tool calls in a session before its skills are reviewed (ADR-0041); 0 turns that review off. */
  skillReviewInterval: z.number().int().min(0).default(10),
});

export const runtimeConfigSchema = z.object({
  default: z.enum(['local', 'cursor', 'claude-code', 'codex', 'antigravity']).default('local'),
});

export const executionConfigSchema = z.object({
  defaultTimeoutMs: z.number().int().positive().default(30000),
  networkEnabled: z.boolean().default(false),
  /** `/remote` tool execution on users' machines over a tailnet (ADR 0034). Off by default. */
  remote: z
    .object({ enabled: z.boolean().default(false) })
    .prefault({ enabled: false }),
});

export const credentialsConfigSchema = z.object({
  encryption: z.enum(['disabled', 'enabled']).default('disabled'),
});

export const acpConfigSchema = z.object({
  enabled: z.boolean().default(false),
  port: z.number().int().positive().default(8765),
  host: z.string().default('127.0.0.1'),
});

export const eventsConfigSchema = z.object({
  provider: z.enum(['local', 'nats']).default('local'),
  url: z.string().optional(),
});

export const channelProviderSchema = z.object({
  enabled: z.boolean().default(false),
  botToken: z.string().optional(),
  defaultAgent: z.string().optional(),
});

export const slackChannelSchema = channelProviderSchema.extend({
  appToken: z.string().optional(),
});

export const whatsappChannelSchema = channelProviderSchema.extend({
  accessToken: z.string().optional(),
  phoneNumberId: z.string().optional(),
  verifyToken: z.string().optional(),
});

export const teamsChannelSchema = channelProviderSchema.extend({
  appId: z.string().optional(),
  appPassword: z.string().optional(),
  serviceUrl: z.string().optional(),
});

export const matrixChannelSchema = channelProviderSchema.extend({
  homeserverUrl: z.string().optional(),
  accessToken: z.string().optional(),
  userId: z.string().optional(),
});

export const emailChannelSchema = channelProviderSchema.extend({
  imapHost: z.string().optional(),
  smtpHost: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
});

export const signalChannelSchema = channelProviderSchema.extend({
  signalCliPath: z.string().optional(),
  phoneNumber: z.string().optional(),
});

export const googleChatChannelSchema = channelProviderSchema.extend({
  webhookUrl: z.string().optional(),
  serviceAccountPath: z.string().optional(),
  space: z.string().optional(),
});

export const feishuChannelSchema = channelProviderSchema.extend({
  webhookUrl: z.string().optional(),
});

export const smsChannelSchema = channelProviderSchema.extend({
  accountSid: z.string().optional(),
  authToken: z.string().optional(),
  fromNumber: z.string().optional(),
});

export const channelsConfigSchema = z.object({
  telegram: channelProviderSchema.optional(),
  discord: channelProviderSchema.optional(),
  whatsapp: whatsappChannelSchema.optional(),
  slack: slackChannelSchema.optional(),
  teams: teamsChannelSchema.optional(),
  matrix: matrixChannelSchema.optional(),
  email: emailChannelSchema.optional(),
  signal: signalChannelSchema.optional(),
  googleChat: googleChatChannelSchema.optional(),
  feishu: feishuChannelSchema.optional(),
  sms: smsChannelSchema.optional(),
  mattermost: channelProviderSchema
    .extend({
      serverUrl: z.string().optional(),
      botToken: z.string().optional(),
    })
    .optional(),
});

export const a2aRemoteSchema = z.object({
  alias: z.string(),
  url: z.string(),
  apiKey: z.string().optional(),
  bearerToken: z.string().optional(),
  description: z.string().optional(),
  timeoutMs: z.number().int().positive().default(120_000),
});

export const a2aApiKeySchema = z.object({
  key: z.string(),
  name: z.string(),
  scopes: z.array(z.string()).default(['*']),
});

export const a2aAuthConfigSchema = z.object({
  // Secure by default (T-052): with no apiKeys configured every request is rejected.
  enabled: z.boolean().default(true),
  apiKeys: z.array(a2aApiKeySchema).default([]),
  jwt: z.object({
    issuer: z.string().optional(),
    audience: z.string().optional(),
    jwksUrl: z.string().optional(),
  }).optional(),
});

export const a2aConfigSchema = z.object({
  enabled: z.boolean().default(false),
  agents: z.union([z.literal('*'), z.array(z.string())]).default('*'),
  remotes: z.array(a2aRemoteSchema).default([]),
  auth: a2aAuthConfigSchema.prefault({ enabled: true }),
  provider: z
    .object({
      organization: z.string().default('Anvio'),
      url: z.string().default(''),
    })
    .optional(),
  // Off by default (T-052): push makes the server POST to caller-supplied URLs.
  pushNotifications: z.boolean().default(false),
});

export const worktreesConfigSchema = z.object({
  enabled: z.boolean().default(false),
  repoPath: z.string().default('..'),
});

export const workspaceSpecSchema = z.object({
  auth: authConfigSchema.prefault({ enabled: false, provider: 'none' }),
  storage: storageConfigSchema.prefault({ provider: 'filesystem', basePath: '.' }),
  memory: memoryConfigSchema.prefault({ provider: 'filesystem', basePath: 'memory' }),
  compaction: compactionConfigSchema.prefault({}),
  learning: learningConfigSchema.prefault({}),
  events: eventsConfigSchema.prefault({ provider: 'local' }),
  runtime: runtimeConfigSchema.prefault({ default: 'local' }),
  execution: executionConfigSchema.prefault({
    defaultTimeoutMs: 30000,
    networkEnabled: false,
    remote: { enabled: false },
  }),
  credentials: credentialsConfigSchema.prefault({ encryption: 'disabled' }),
  acp: acpConfigSchema.prefault({ enabled: false, port: 8765, host: '127.0.0.1' }),
  channels: channelsConfigSchema.optional(),
  a2a: a2aConfigSchema.prefault({ enabled: false }),
  worktrees: worktreesConfigSchema.prefault({ enabled: false, repoPath: '..' }),
  defaultAgent: z.string().optional(),
  defaultSoul: z.string().optional(),
  defaultUserId: z.string().default('local-user'),
});

export const workspaceDefinitionSchema = z.object({
  apiVersion: z.literal('anvio.io/v1'),
  kind: z.literal('Workspace'),
  metadata: z.object({
    name: z.string().default('default'),
    version: z.string().default('1.0.0'),
  }),
  spec: workspaceSpecSchema,
});

export type WorkspaceDefinition = z.infer<typeof workspaceDefinitionSchema>;
export type AuthConfig = z.infer<typeof authConfigSchema>;
export type StorageConfig = z.infer<typeof storageConfigSchema>;
export type CompactionConfig = z.infer<typeof compactionConfigSchema>;
export type MemoryConfig = z.infer<typeof memoryConfigSchema>;
export type A2AConfig = z.infer<typeof a2aConfigSchema>;
export type A2ARemoteConfig = z.infer<typeof a2aRemoteSchema>;
export type A2AAuthConfig = z.infer<typeof a2aAuthConfigSchema>;
export type A2AApiKey = z.infer<typeof a2aApiKeySchema>;

export function parseWorkspaceDefinition(input: unknown): WorkspaceDefinition {
  return workspaceDefinitionSchema.parse(input);
}

/**
 * JSON Schema of `spec` as an author writes it (input side: defaults are optional).
 *
 * For the dashboard's config editor, which lists each section's fields from this
 * rather than a hand-kept copy that drifts from the zod source. Anything zod cannot
 * express in JSON Schema degrades to "any" instead of throwing — the outline is a
 * reference, and validation still runs through {@link parseWorkspaceDefinition}.
 */
export function workspaceSpecJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(workspaceSpecSchema, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
}
