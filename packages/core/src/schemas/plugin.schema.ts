import { z } from 'zod';

/** Plugin, skill, agent and persona names double as file names, so keep them plain. */
export const pluginNameSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be kebab-case (a-z, 0-9, -)')
  .max(64);

/** `mcpServers` entry as written by Claude Code and Cursor: a command, or a url. */
export const pluginMcpServerSchema = z
  .object({
    command: z.string().min(1).optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    url: z.string().url().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  })
  .refine((s) => (s.command === undefined) !== (s.url === undefined), {
    message: 'needs either command or url',
  });

const pluginMcpServersSchema = z.record(
  z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, 'invalid MCP server id'),
  pluginMcpServerSchema,
);

/** Contents of the bundle's `mcp.json`. */
export const pluginMcpFileSchema = z.object({ mcpServers: pluginMcpServersSchema });

/** `anvio-plugin.yaml` (ADR-0040). Paths are relative to the bundle root. */
export const pluginManifestSchema = z.object({
  apiVersion: z.literal('anvio.io/v1'),
  kind: z.literal('Plugin'),
  metadata: z.object({
    name: pluginNameSchema,
    version: z.string().min(1),
    description: z.string().optional(),
    author: z.object({ name: z.string() }).optional(),
    homepage: z.string().optional(),
    tags: z.array(z.string()).default([]),
  }),
  spec: z
    .object({
      skills: z.array(z.string().min(1)).default([]),
      mcpServers: z.union([z.string().min(1), pluginMcpServersSchema]).optional(),
      /** Tool ids the plugin relies on. Shown at install, never enabled. */
      tools: z.array(z.string()).default([]),
      agents: z.array(z.string().min(1)).default([]),
      personas: z.array(z.string().min(1)).default([]),
      requires: z
        .object({
          env: z.array(z.string()).default([]),
          bins: z.array(z.string()).default([]),
          engines: z.object({ anvio: z.string().optional() }).prefault({}),
        })
        .prefault({}),
    })
    .strict(),
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;
export type PluginMcpServer = z.infer<typeof pluginMcpServerSchema>;

/** One entry of `workspace/plugins/_installed/manifest.yaml`. */
export const installedPluginSchema = z.object({
  name: pluginNameSchema,
  version: z.string(),
  description: z.string().optional(),
  ecosystem: z.literal('anvio'),
  source: z.string(),
  path: z.string().optional(),
  ref: z.string().optional(),
  /** Git commit that was installed; absent for local directories. */
  commit: z.string().optional(),
  installedAt: z.string(),
  skills: z.array(z.string()),
  agents: z.array(z.string()),
  personas: z.array(z.string()),
  /** Workspace-relative file to SHA-256, to notice edits before removing. */
  files: z.record(z.string(), z.string()),
  /** MCP server id to the command or url it was installed with. */
  mcpServers: z.record(z.string(), z.string()),
});

export const pluginLedgerSchema = z.object({
  apiVersion: z.literal('anvio.io/v1'),
  kind: z.literal('PluginManifest'),
  spec: z.object({ installed: z.array(installedPluginSchema) }),
});

export type InstalledPlugin = z.infer<typeof installedPluginSchema>;
