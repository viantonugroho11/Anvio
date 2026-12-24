import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  AnvioError,
  expandEnvDeep,
  parseAgentDefinition,
  parsePersonaDefinition,
  parseSkillDefinition,
  parseWorkspaceDefinition,
  parseAgentMd,
  parseSkillMd,
  parsePersonaMd,
  type AgentDefinition,
  type ConfigLoader,
  type PersonaProfile,
  type SkillDefinition,
  searchSessionMessages,
  type SessionSearchHit,
  type StoredSession,
  type SessionStore,
  type StorageConfig,
  type WorkspaceDefinition,
  type ArtifactStore,
  type CreateArtifactInput,
  type AgentArtifact,
  type AgentRunStatus,
  personaProfileSchema,
  DEFAULT_MODELS,
  MODEL_IDS,
} from '@anvio/core';
import { FilesystemStorageProvider } from '@anvio/storage';
import { v4 as uuidv4 } from 'uuid';
import { createWorktreeManager } from './git-worktree-manager.js';
import { openSqliteSessionStore, resolveSessionDbPath } from './sqlite-session-store.js';
import type { WorktreeManager } from '@anvio/core';

export const WORKSPACE_DIRS = [
  'agents',
  'souls',
  'personas',
  'skills',
  'goals',
  'sessions',
  'memory',
  'workflows',
  'automations',
  'blueprints',
  'kanban',
  'hooks',
  'credentials',
  'providers',
  'batch',
  'audit',
  'tools',
  'mcp',
  'artifacts',
  'worktrees',
  'inbox',
  'harness',
  'connections',
  'knowledge',
] as const;

export class Workspace {
  readonly rootDir: string;
  readonly config: WorkspaceDefinition;
  readonly storage: FilesystemStorageProvider;
  readonly loader: WorkspaceConfigLoader;
  readonly sessions: SessionStore;
  readonly artifacts: FilesystemArtifactStore;
  readonly worktrees: WorktreeManager | null;

  private constructor(rootDir: string, config: WorkspaceDefinition, sessions: SessionStore) {
    this.rootDir = rootDir;
    this.config = config;
    this.storage = new FilesystemStorageProvider(rootDir);
    this.loader = new WorkspaceConfigLoader(this.storage);
    this.sessions = sessions;
    this.artifacts = new FilesystemArtifactStore(this.storage);
    this.worktrees = createWorktreeManager(rootDir, config.spec.worktrees);
  }

  static async open(rootDir: string): Promise<Workspace> {
    const configPath = path.join(rootDir, 'anvio.yaml');
    let config: WorkspaceDefinition;
    let source: string | null = null;
    try {
      source = await fs.readFile(configPath, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (source === null) {
      config = parseWorkspaceDefinition({
        apiVersion: 'anvio.io/v1',
        kind: 'Workspace',
        metadata: { name: 'default' },
        spec: {},
      });
    } else {
      // A file that exists but does not parse used to be replaced by the defaults —
      // auth disabled included — so one YAML typo silently opened the API.
      try {
        config = parseWorkspaceDefinition(expandEnvDeep(parseYaml(source)));
      } catch (error) {
        throw new Error(
          `Invalid workspace config ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
    }
    const sessions = await createSessionStore(config.spec.storage, rootDir);
    return new Workspace(rootDir, config, sessions);
  }

  /** Create the directories and default config files that are missing; never overwrites one. */
  static async init(rootDir: string): Promise<Workspace> {
    for (const dir of WORKSPACE_DIRS) {
      await fs.mkdir(path.join(rootDir, dir), { recursive: true });
    }
    await fs.mkdir(path.join(rootDir, 'automations', '_state'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'memory', 'sessions'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'credentials', 'encrypted'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'souls', '_cache'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'connections', '_state'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'skills', '_drafts'), { recursive: true });
    await fs.mkdir(path.join(rootDir, 'knowledge'), { recursive: true });
    const defaults: Record<string, string> = {
      'anvio.yaml': defaultAnvioYaml(),
      'providers/routing.yaml': defaultRoutingYaml(),
      'mcp/servers.yaml': defaultMcpServersYaml(),
      'hooks/hooks.yaml': defaultHooksYaml(),
      'harness/defaults.yaml': defaultHarnessYaml(),
      'harness/channel-profiles.yaml': defaultHarnessProfilesYaml(),
      'tools/gateway.yaml': defaultToolGatewayYaml(),
    };
    for (const [file, content] of Object.entries(defaults)) {
      await writeIfMissing(path.join(rootDir, file), content);
    }
    return Workspace.open(rootDir);
  }
}

async function writeIfMissing(file: string, content: string): Promise<void> {
  try {
    await fs.writeFile(file, content, { encoding: 'utf-8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

function defaultAnvioYaml(): string {
  return `# Anvio Workspace Configuration
apiVersion: anvio.io/v1
kind: Workspace
metadata:
  name: default
  version: "1.0.0"
spec:
  auth:
    enabled: false
  storage:
    provider: filesystem   # filesystem | sqlite (Hermes-style state.db)
    basePath: .
    # connectionString: sqlite:./state.db
  memory:
    provider: filesystem
    basePath: memory
  events:
    provider: local
  # channels:
  #   telegram:
  #     enabled: true
  #   discord:
  #     enabled: true
  #   slack:
  #     enabled: true
  #     # SLACK_BOT_TOKEN + SLACK_APP_TOKEN (Socket Mode)
  #   whatsapp:
  #     enabled: true
  #     # WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN
  #     # Webhook: POST /api/channels/whatsapp/webhook
  worktrees:
    enabled: false
    repoPath: ..
  defaultAgent: architect
  defaultUserId: local-user
`;
}

export function defaultRoutingYaml(): string {
  return `# Provider routing — see docs/36-provider-routing.md
apiVersion: anvio.io/v1
kind: ProviderRouting
metadata:
  name: default
spec:
  defaultStrategy: highest_quality
  routes:
    coding:
      strategy: coding_optimized
      primary:
        provider: anthropic
        model: ${DEFAULT_MODELS.anthropic}
        pool: anthropic
      fallback:
        - provider: openai
          model: ${MODEL_IDS.openaiGpt4o}
          pool: openai
    chat:
      strategy: cheapest
      primary:
        provider: anthropic
        model: ${MODEL_IDS.anthropicHaiku45}
        pool: anthropic
      fallback:
        - provider: anthropic
          model: ${DEFAULT_MODELS.anthropic}
          pool: anthropic
`;
}

function defaultMcpServersYaml(): string {
  return `# MCP server registry — see docs/38-integration-architecture.md
apiVersion: anvio.io/v1
kind: McpConfig
metadata:
  name: default
spec:
  servers:
    github:
      command: npx
      args:
        - -y
        - "@modelcontextprotocol/server-github"
      env:
        GITHUB_TOKEN: \${GITHUB_TOKEN}
      enabled: false
`;
}

function defaultHooksYaml(): string {
  return `# Event hooks — see docs/31-event-hooks.md
apiVersion: anvio.io/v1
kind: HookRegistry
spec:
  hooks:
    - event: onGoalCreated
      handlers: []
    - event: onGoalCompleted
      handlers: []
`;
}

function defaultHarnessYaml(): string {
  return `# Channel Harness — Phase G
apiVersion: anvio.io/v1
kind: HarnessDefaults
metadata:
  name: default
spec:
  enabled: true
  soulSlug: architect-soul
  suppressRawOutput: true
  idleMinutes: 15
  resumeSessions: true
  connectBroker:
    enabled: true
    encryptionKeyEnv: ANVIO_CONNECTION_ENCRYPTION_KEY
    defaultTtlSeconds: 3600
`;
}

function defaultHarnessProfilesYaml(): string {
  return `apiVersion: anvio.io/v1
kind: HarnessChannelProfiles
metadata:
  name: default
spec:
  profiles:
    - name: slack-like
      channels: [slack]
      engageOn: mention
      disengageOn: mention_other
      dmPolicy: manager_only
    - name: telegram-like
      channels: [telegram]
      engageOn: mention
      disengageOn: never
      dmPolicy: anyone
    - name: discord-like
      channels: [discord]
      engageOn: mention
      disengageOn: never
      dmPolicy: anyone
    - name: web-like
      channels: [web-chat, rest]
      engageOn: always
      disengageOn: never
      dmPolicy: anyone
    - name: cli-like
      channels: [cli]
      engageOn: always
      disengageOn: never
      dmPolicy: anyone
    - name: whatsapp-like
      channels: [whatsapp]
      engageOn: always
      disengageOn: never
      dmPolicy: anyone
`;
}

function defaultToolGatewayYaml(): string {
  return `# Built-in tool gateway
apiVersion: anvio.io/v1
kind: ToolGateway
metadata:
  name: default
spec:
  enabled: true
  tools:
    web_fetch:
      enabled: true
    web_search:
      enabled: false
    file_read:
      enabled: true
    file_write:
      enabled: false
    glob_files:
      enabled: true
    grep_search:
      enabled: true
    execute_code:
      enabled: false
    browser:
      enabled: false
    image_generate:
      enabled: false
    text_to_speech:
      enabled: false
    memory_recall:
      enabled: true
    list_dir:
      enabled: true
    edit_file:
      enabled: false
    run_shell:
      enabled: false
    http_request:
      enabled: true
    path_exists:
      enabled: true
    file_delete:
      enabled: false
    append_file:
      enabled: false
    json_parse:
      enabled: true
    datetime_now:
      enabled: true
    web_extract:
      enabled: true
    search_files:
      enabled: true
    todo:
      enabled: true
    clarify:
      enabled: true
    session_search:
      enabled: true
  webSearch:
    provider: brave
    apiKeyEnv: WEB_SEARCH_API_KEY
`;
}

export class WorkspaceConfigLoader implements ConfigLoader {
  constructor(private readonly storage: FilesystemStorageProvider) {}

  async listAgents(): Promise<string[]> {
    const files = await this.storage.list('agents');
    return this.listArtifactSlugs(files, ['.yaml', '.yml', '.md']);
  }

  async loadAgent(name: string): Promise<AgentDefinition> {
    const md = await this.readText(`agents/${name}.md`, `agents/${name}/AGENT.md`);
    if (md) return parseAgentMd(md, name);
    const yaml = await this.readYaml(`agents/${name}.yaml`, `agents/${name}.yml`);
    return parseAgentDefinition(yaml);
  }

  async loadPersona(slug: string): Promise<PersonaProfile> {
    const md = await this.readText(`personas/${slug}.md`, `personas/${slug}/PERSONA.md`);
    if (md) {
      const def = parsePersonaMd(md, slug);
      return personaProfileSchema.parse(def.spec);
    }
    const yaml = await this.readYaml(`personas/${slug}.yaml`, `personas/${slug}.yml`);
    const def = parsePersonaDefinition(yaml);
    return personaProfileSchema.parse(def.spec);
  }

  async loadSkill(slug: string): Promise<SkillDefinition> {
    const flat = await this.readText(`skills/${slug}.md`);
    if (flat) return parseSkillMd(flat, slug);
    const nested = await this.readText(`skills/${slug}/SKILL.md`);
    if (nested) return parseSkillMd(nested, slug, { baseDir: `skills/${slug}` });
    const yaml = await this.readYaml(`skills/${slug}.yaml`, `skills/${slug}.yml`);
    return parseSkillDefinition(yaml);
  }

  async listSkills(): Promise<string[]> {
    const files = await this.storage.list('skills');
    return this.listArtifactSlugs(files, ['.yaml', '.yml', '.md'], ['SKILL.md']);
  }

  async listPersonas(): Promise<string[]> {
    const files = await this.storage.list('personas');
    return this.listArtifactSlugs(files, ['.yaml', '.yml', '.md'], ['PERSONA.md']);
  }

  private async readText(...candidates: string[]): Promise<string | null> {
    for (const key of candidates) {
      const raw = await this.storage.read(key);
      if (raw) return raw;
    }
    return null;
  }

  private listArtifactSlugs(
    files: string[],
    extensions: string[],
    nestedNames: string[] = [],
  ): string[] {
    const slugs = new Set<string>();
    for (const file of files) {
      if (nestedNames.some((n) => file.endsWith(`/${n}`))) {
        slugs.add(file.split('/').at(-2)!);
        continue;
      }
      const ext = path.extname(file);
      if (extensions.includes(ext)) {
        slugs.add(path.basename(file, ext));
      }
    }
    return [...slugs].filter((s) => !s.startsWith('_'));
  }

  private async readYaml(...candidates: string[]): Promise<unknown> {
    for (const key of candidates) {
      const raw = await this.storage.read(key);
      if (raw) return expandEnvDeep(parseYaml(raw));
    }
    throw new AnvioError('NOT_FOUND', `Config not found: ${candidates.join(' or ')}`);
  }
}

export class FilesystemSessionStore implements SessionStore {
  /**
   * channel + thread → session id. Every inbound channel message resolves its
   * session by thread, and that used to read every session file — so the cost of
   * one message grew with the number of sessions ever created. Entries are only
   * hints: a hit is re-read and checked, a miss falls back to the full scan, so
   * sessions written by another process or removed from disk are still handled.
   */
  private readonly threadIndex = new Map<string, string>();

  constructor(private readonly storage: FilesystemStorageProvider) {}

  private key(id: string): string {
    return `sessions/${id}.json`;
  }

  private static threadKey(channel: string, threadId: string): string {
    return `${channel}\u0000${threadId}`;
  }

  private remember(session: StoredSession): void {
    const thread = session.channelThread;
    if (thread)
      this.threadIndex.set(
        FilesystemSessionStore.threadKey(thread.channel, thread.threadId),
        session.id,
      );
  }

  async create(
    session: Omit<StoredSession, 'id' | 'createdAt' | 'lastActiveAt'>,
  ): Promise<StoredSession> {
    const now = new Date().toISOString();
    const stored: StoredSession = {
      ...session,
      id: uuidv4(),
      createdAt: now,
      lastActiveAt: now,
    };
    await this.storage.writeJson(this.key(stored.id), stored);
    this.remember(stored);
    return stored;
  }

  async get(id: string): Promise<StoredSession | null> {
    return this.storage.readJson<StoredSession>(this.key(id));
  }

  async update(id: string, patch: Partial<StoredSession>): Promise<StoredSession | null> {
    const existing = await this.get(id);
    if (!existing) return null;
    const updated: StoredSession = {
      ...existing,
      ...patch,
      lastActiveAt: new Date().toISOString(),
    };
    await this.storage.writeJson(this.key(id), updated);
    this.remember(updated);
    return updated;
  }

  async list(userId?: string): Promise<StoredSession[]> {
    const files = await this.storage.list('sessions');
    const sessions: StoredSession[] = [];
    for (const file of files.filter((f) => f.endsWith('.json'))) {
      const s = await this.storage.readJson<StoredSession>(file);
      if (!s) continue;
      this.remember(s);
      if (!userId || s.userId === userId) sessions.push(s);
    }
    return sessions;
  }

  async getByChannelThread(channel: string, threadId: string): Promise<StoredSession | null> {
    const matches = (s: StoredSession | null): s is StoredSession =>
      s?.channelThread?.channel === channel && s.channelThread?.threadId === threadId;
    const key = FilesystemSessionStore.threadKey(channel, threadId);
    const hinted = this.threadIndex.get(key);
    if (hinted) {
      const session = await this.get(hinted);
      if (matches(session)) return session;
      this.threadIndex.delete(key);
    }
    return (await this.list()).find(matches) ?? null;
  }

  async searchMessages(userId: string, query: string, limit?: number): Promise<SessionSearchHit[]> {
    return searchSessionMessages(await this.list(userId), query, limit);
  }

  async listActive(userId?: string): Promise<StoredSession[]> {
    const active: AgentRunStatus[] = [
      'assembling_context',
      'calling_model',
      'tool_executing',
      'awaiting_approval',
      'storing_memory',
    ];
    const sessions = await this.list(userId);
    return sessions.filter((s) => active.includes(s.status));
  }
}

export class FilesystemArtifactStore implements ArtifactStore {
  constructor(private readonly storage: FilesystemStorageProvider) {}

  private indexKey(id: string): string {
    return `artifacts/${id}.json`;
  }

  async create(input: CreateArtifactInput): Promise<AgentArtifact> {
    const id = uuidv4();
    const filename = `${id}.md`;
    const path = `artifacts/${input.sessionId}/${filename}`;
    await this.storage.write(path, input.content);
    const artifact: AgentArtifact = {
      id,
      sessionId: input.sessionId,
      agentId: input.agentId,
      kind: input.kind,
      title: input.title,
      path,
      createdAt: new Date().toISOString(),
      metadata: input.metadata,
    };
    await this.storage.writeJson(this.indexKey(id), artifact);
    return artifact;
  }

  async get(id: string): Promise<AgentArtifact | null> {
    return this.storage.readJson<AgentArtifact>(this.indexKey(id));
  }

  async list(sessionId?: string): Promise<AgentArtifact[]> {
    const files = await this.storage.list('artifacts');
    const artifacts: AgentArtifact[] = [];
    for (const file of files.filter((f) => f.endsWith('.json') && !f.includes('/'))) {
      const a = await this.storage.readJson<AgentArtifact>(file);
      if (a && (!sessionId || a.sessionId === sessionId)) artifacts.push(a);
    }
    return artifacts;
  }
}

export { createWorktreeManager, GitWorktreeManager } from './git-worktree-manager.js';
export {
  readWorkspaceConfigSource,
  validateWorkspaceConfigSource,
  writeWorkspaceConfigSource,
  workspaceConfigPath,
  WorkspaceConfigConflictError,
  WorkspaceConfigInvalidError,
  type WorkspaceConfigSource,
  type ConfigIssue,
  type ConfigValidation,
  type WriteWorkspaceConfigOptions,
} from './workspace-config.js';
export {
  SqliteSessionStore,
  openSqliteSessionStore,
  resolveSessionDbPath,
} from './sqlite-session-store.js';
export {
  TRASH_DIRNAME,
  moveToTrash,
  restoreFromTrash,
  listTrash,
  pruneTrash,
  type TrashablePrimitive,
  type TrashEntry,
  type MoveToTrashResult,
  type RestoreResult,
  type PruneOptions,
  type PruneResult,
} from './trash.js';
export {
  scaffoldPrimitive,
  removePrimitive,
  editPrimitive,
  resolvePrimitivePath,
  primitiveDir,
  defaultExtension,
  appendMutationAudit,
  readMutationAudit,
  shortHash,
  type MutationAction,
  type MutationAuditRecord,
  type MutationFile,
  type ScaffoldOptions,
  type ScaffoldResult,
  type EditOptions,
  type EditResult,
  type RemoveOptions,
  type RemoveResult,
} from './mutations.js';

export {
  SkillLedger,
  formatSkillHistory,
  type SkillLedgerOptions,
  type SkillRollbackOptions,
  type SkillRollbackResult,
} from './skill-ledger.js';

export {
  SkillUsage,
  archiveSkill,
  listUnusedSkills,
  type SkillUsageData,
  type UnusedSkill,
} from './skill-usage.js';

export async function createSessionStore(
  storageConfig: StorageConfig,
  workspaceRoot: string,
): Promise<SessionStore> {
  const fileSessions = new FilesystemSessionStore(new FilesystemStorageProvider(workspaceRoot));
  if (storageConfig.provider === 'sqlite') {
    const dbPath = resolveSessionDbPath(workspaceRoot, storageConfig.connectionString);
    const store = await openSqliteSessionStore(dbPath);
    // Switching a workspace to SQLite must not lose its chats. The JSON files stay.
    if (store.isEmpty()) store.importSessions(await fileSessions.list());
    return store;
  }
  return fileSessions;
}
