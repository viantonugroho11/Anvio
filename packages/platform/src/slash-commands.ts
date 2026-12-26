// Platform-side factory: composes a SlashCommandRegistry from workspace
// content and the built-in commands. See ADR-0023.
//
// Wired into createPlatform and consumed by every channel adapter that has
// slash-prefixed traffic. Runs BEFORE the harness gate so `/help` in a DM
// on a restricted-zone workspace still gets a reply, rather than being
// silently dropped.

import path from 'node:path';
import type {
  AgentDefinition,
  ConfigLoader,
  SessionStore,
  SkillDefinition,
  SlashCommand,
  SlashCommandRegistry,
  SlashCommandResult,
} from '@anvio/core';
import { resetSession } from '@anvio/core';
import { draftBody, type LearningEngine, type PromoteAllResult } from '@anvio/learning';
import type { GoalEngine } from '@anvio/core';
import type { SoulService } from '@anvio/souls';
import type { IntegrationRegistry, McpBridge } from '@anvio/integrations';
import { formatSkillHistory, type SkillLedger } from '@anvio/workspace';

export interface SlashCommandFactoryOptions {
  loader: ConfigLoader;
  sessions: SessionStore;
  defaultAgent: string;
  learningEngine?: LearningEngine;
  /** Enables `/skills history` and `/skills rollback`. */
  skillLedger?: SkillLedger;
  workspacePath: string;
  soulService?: SoulService;
  /**
   * Getter (not the engine itself) because platform's goal engine is
   * constructed after the slash-command registry — the workflow executor
   * and the goal engine reference each other in a cycle. The getter is
   * invoked at command-dispatch time, well after wiring.
   */
  goalEngine?: () => GoalEngine | undefined;
  mcpBridge?: McpBridge;
  integrationRegistry?: IntegrationRegistry;
}

/** Chat surfaces choke on multi-KB replies. */
const MAX_DIFF_CHARS = 2000;

const MAX_LISTED_DRAFTS = 8;

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function shorten(text: string): string {
  if (text.length <= MAX_DIFF_CHARS) return text;
  return `${text.slice(0, MAX_DIFF_CHARS)}\n… (truncated, ${text.length - MAX_DIFF_CHARS} more chars)`;
}

async function rollbackSkill(
  ledger: SkillLedger,
  id: string,
  ctx: { userId: string; channel: string; sessionId: string; argsList: string[] },
): Promise<string> {
  try {
    const { status, slug, diff, entryId } = await ledger.rollback(id, {
      actor: ctx.userId,
      channel: ctx.channel,
      sessionId: ctx.sessionId,
      force: ctx.argsList.includes('--force'),
    });
    if (status === 'conflict') {
      return `Skill ${slug} changed since ${id} — re-run with --force to apply.\n\n${shorten(diff ?? '')}`;
    }
    if (status === 'unchanged') return `Skill ${slug} already is as it was before ${id}.`;
    return `Rolled back ${id} (${slug}).${entryId ? `\nUndo: /skills rollback ${entryId}` : ''}`;
  } catch (error) {
    return `Rollback failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function describePromoteAll({
  saved,
  skipped,
}: PromoteAllResult): Pick<SlashCommandResult, 'reply' | 'actions'> {
  if (saved.length + skipped.length === 0) return { reply: 'No skill drafts pending.' };
  const list = (lines: string[]) => [
    ...lines.slice(0, MAX_LISTED_DRAFTS),
    ...(lines.length > MAX_LISTED_DRAFTS ? [`… and ${lines.length - MAX_LISTED_DRAFTS} more`] : []),
  ];
  return {
    reply: [
      saved.length > 0 ? `✅ Saved ${saved.length} as skills` : 'No draft was saved.',
      ...list(saved.map((d) => `• ${cut(d.name, 80)}`)),
      ...(skipped.length > 0
        ? [
            `\n📝 ${skipped.length} still a draft. Look at them with /drafts.`,
            ...list(skipped.map((d) => `• ${cut(d.name, 80)}: ${d.reason}`)),
          ]
        : []),
    ].join('\n'),
    actions: saved.slice(0, MAX_LISTED_DRAFTS).flatMap((d) =>
      d.entryId
        ? [
            {
              label: `↩️ Undo ${cut(d.name, 28)}`,
              command: `/skills rollback ${d.entryId}`,
              once: true,
            },
          ]
        : [],
    ),
  };
}

/**
 * Build the registry the platform hands out. Keep it small on purpose —
 * every command here is one that has to work on every channel.
 */
export function createSlashCommandRegistry(
  options: SlashCommandFactoryOptions,
): SlashCommandRegistry {
  const commands = new Map<string, SlashCommand>();

  const register = (cmd: SlashCommand): void => {
    commands.set(cmd.name.toLowerCase(), cmd);
  };

  const helpHandler: SlashCommand['handler'] = async () => ({
    swallow: true,
    reply: [...commands.values()].map((c) => `/${c.name} — ${c.description}`).join('\n'),
  });
  register({
    name: 'help',
    description: 'Show available commands',
    handler: helpHandler,
  });
  // Openclaw/Hermes call this /commands. Register both so the picker
  // shows either name depending on the user's muscle memory.
  register({
    name: 'commands',
    description: 'Show available commands (alias for /help)',
    handler: helpHandler,
  });

  register({
    name: 'whoami',
    description: 'Show current session, thread, and active agent',
    handler: async (ctx) => {
      const stored = await options.sessions.get(ctx.sessionId);
      return {
        swallow: true,
        reply: [
          `Session: ${ctx.sessionId}`,
          `Thread:  ${ctx.threadId}`,
          `User:    ${ctx.userId}`,
          `Agent:   ${stored?.agentName ?? options.defaultAgent}`,
          `Channel: ${ctx.channel}${ctx.isDm ? ' (dm)' : ''}`,
        ].join('\n'),
      };
    },
  });

  register({
    name: 'agents',
    description: 'List workspace agents',
    handler: async (ctx) => {
      const slugs = await options.loader.listAgents();
      const stored = await options.sessions.get(ctx.sessionId);
      const active = stored?.agentName ?? options.defaultAgent;
      const lines = await Promise.all(
        slugs.map(async (slug) => {
          const marker = slug === active ? '● ' : '  ';
          try {
            const agent = (await options.loader.loadAgent(slug)) as AgentDefinition;
            return `${marker}${slug} — ${agent.spec.description}`;
          } catch {
            return `${marker}${slug}`;
          }
        }),
      );
      return {
        swallow: true,
        reply: lines.length > 0 ? lines.join('\n') : 'No agents in workspace.',
      };
    },
  });

  register({
    name: 'agent',
    description: 'Switch active agent for this thread: /agent <slug>',
    handler: async (ctx) => {
      const slug = ctx.argsList[0];
      if (!slug) {
        return { swallow: true, reply: 'Usage: /agent <slug>' };
      }
      const known = await options.loader.listAgents();
      if (!known.includes(slug)) {
        return {
          swallow: true,
          reply: `Unknown agent: ${slug}. /agents to list.`,
        };
      }
      return {
        swallow: true,
        reply: `Active agent set to ${slug}.`,
        updateSession: { agentName: slug },
      };
    },
  });

  register({
    name: 'skills',
    description: 'List skills, or undo a change: /skills [history [slug] | rollback <id> [--force]]',
    handler: async (ctx) => {
      const [sub, target] = ctx.argsList;
      const ledger = options.skillLedger;
      if (ledger && sub === 'history') {
        const entries = await ledger.history(target, 10);
        const none = `No skill changes recorded${target ? ` for ${target}` : ''}.`;
        return {
          swallow: true,
          reply: entries.length > 0 ? formatSkillHistory(entries) : none,
        };
      }
      if (ledger && sub === 'rollback') {
        if (!target || target.startsWith('--')) {
          return { swallow: true, reply: 'Usage: /skills rollback <id> [--force]' };
        }
        return { swallow: true, reply: await rollbackSkill(ledger, target, ctx) };
      }
      const slugs = await options.loader.listSkills();
      const lines = await Promise.all(
        slugs.map(async (slug) => {
          try {
            const s = (await options.loader.loadSkill(slug)) as SkillDefinition;
            return `  ${slug} — ${s.spec.description}`;
          } catch {
            return `  ${slug}`;
          }
        }),
      );
      return {
        swallow: true,
        reply: lines.length > 0 ? lines.join('\n') : 'No skills in workspace.',
      };
    },
  });

  register({
    name: 'reset',
    description: 'Start a fresh session; the old chat stays searchable',
    handler: async () => ({
      swallow: true,
      reply: 'Session reset. Next message starts fresh; the old chat can still be searched.',
      updateSession: { reset: true },
    }),
  });

  if (options.soulService) {
    const souls = options.soulService;
    register({
      name: 'souls',
      description: 'List souls in this workspace',
      handler: async () => {
        const slugs = await souls.list();
        if (slugs.length === 0) {
          return { swallow: true, reply: 'No souls in workspace.' };
        }
        const lines = await Promise.all(
          slugs.map(async (slug) => {
            try {
              const soul = await souls.get(slug);
              return `  ${slug} — ${soul.spec.name}`;
            } catch {
              return `  ${slug}`;
            }
          }),
        );
        return { swallow: true, reply: lines.join('\n') };
      },
    });
    register({
      name: 'soul',
      description: 'Show a soul: /soul <slug>',
      handler: async (ctx) => {
        const slug = ctx.argsList[0];
        if (!slug) return { swallow: true, reply: 'Usage: /soul <slug>' };
        try {
          const soul = await souls.get(slug);
          const evolution = soul.spec.evolution;
          const identity = soul.spec.identity;
          return {
            swallow: true,
            reply: [
              `${slug} — ${soul.spec.name}`,
              identity?.role ? `role: ${identity.role}` : undefined,
              identity?.description ? `description: ${identity.description}` : undefined,
              soul.spec.values.length
                ? `values: ${soul.spec.values.join(', ')}`
                : undefined,
              `evolution: allowAutoUpdate=${evolution.allowAutoUpdate} captureOn=${evolution.captureOn}`,
            ]
              .filter((line): line is string => Boolean(line))
              .join('\n'),
          };
        } catch (error) {
          return {
            swallow: true,
            reply: `Soul not found: ${slug} (${error instanceof Error ? error.message : String(error)})`,
          };
        }
      },
    });
  }

  if (options.goalEngine) {
    const goalEngineRef = options.goalEngine;
    register({
      name: 'goals',
      description: 'List goals: /goals [--status active|completed|paused]',
      handler: async (ctx) => {
        const engine = goalEngineRef();
        if (!engine) {
          return { swallow: true, reply: 'Goal engine not available.' };
        }
        const statusIdx = ctx.argsList.indexOf('--status');
        const status =
          statusIdx >= 0 ? (ctx.argsList[statusIdx + 1] as 'active' | 'completed' | 'paused' | undefined) : undefined;
        const items = await engine.list(status);
        if (items.length === 0) {
          return { swallow: true, reply: 'No goals.' };
        }
        const lines = items.map(
          (g: { metadata: { slug: string }; spec: { status: string; priority: string; title: string; progress: { percent: number } } }) =>
            `  ${g.metadata.slug} [${g.spec.status}] ${g.spec.priority} — ${g.spec.title} (${g.spec.progress.percent}%)`,
        );
        return { swallow: true, reply: lines.join('\n') };
      },
    });
    register({
      name: 'goal',
      description: 'Show a goal: /goal <slug>',
      handler: async (ctx) => {
        const slug = ctx.argsList[0];
        if (!slug) return { swallow: true, reply: 'Usage: /goal <slug>' };
        const engine = goalEngineRef();
        if (!engine) return { swallow: true, reply: 'Goal engine not available.' };
        const goal = await engine.get(slug);
        if (!goal) return { swallow: true, reply: `Goal not found: ${slug}` };
        return {
          swallow: true,
          reply: [
            `${slug} — ${goal.spec.title}`,
            `status: ${goal.spec.status} · priority: ${goal.spec.priority}`,
            `progress: ${goal.spec.progress.percent}%`,
            goal.spec.description ? `description: ${goal.spec.description}` : undefined,
          ]
            .filter((line): line is string => Boolean(line))
            .join('\n'),
        };
      },
    });
  }

  if (options.integrationRegistry) {
    const integrations = options.integrationRegistry;
    const bridge = options.mcpBridge;
    register({
      name: 'mcp',
      description: 'MCP servers: /mcp [list|health]',
      handler: async (ctx) => {
        const sub = ctx.argsList[0] ?? 'list';
        if (sub === 'list' || sub === undefined) {
          const entries = await integrations.list();
          if (entries.length === 0) {
            return { swallow: true, reply: 'No MCP servers configured.' };
          }
          return {
            swallow: true,
            reply: entries
              .map(
                (e) =>
                  `  ${e.id} [${e.enabled ? 'enabled' : 'disabled'}] ${e.server.command ?? e.server.url}`,
              )
              .join('\n'),
          };
        }
        if (sub === 'health') {
          if (!bridge) {
            return { swallow: true, reply: 'MCP bridge not available.' };
          }
          const report = await bridge.getHealthReport();
          return { swallow: true, reply: JSON.stringify(report, null, 2) };
        }
        return { swallow: true, reply: 'Usage: /mcp [list|health]' };
      },
    });
  }

  if (options.learningEngine) {
    const learning = options.learningEngine;
    register({
      name: 'drafts',
      description: 'List pending skill drafts from this workspace',
      handler: async () => {
        const drafts = await learning.pendingDrafts();
        if (drafts.length === 0) return { swallow: true, reply: 'No skill drafts pending.' };
        const shown = drafts.slice(0, MAX_LISTED_DRAFTS);
        const more = drafts.length - shown.length;
        return {
          swallow: true,
          reply: [
            `📝 Skill drafts (${drafts.length}), newest first`,
            ...shown.map(
              (d, i) =>
                `\n${i + 1}. ${d.name}${d.description ? `\n${cut(d.description, 140)}` : ''}`,
            ),
            ...(more > 0 ? [`\n… and ${more} older`] : []),
          ].join('\n'),
          actions: [
            ...shown.map((d, i) => ({
              label: `${i + 1}. ${cut(d.name, 28)}`,
              command: `/draft ${d.slug}`,
            })),
            ...(drafts.length > 1
              ? [{ label: '✅ Save all', command: '/promote all', once: true }]
              : []),
          ],
        };
      },
    });

    register({
      name: 'draft',
      description: 'Show a draft: /draft <slug>',
      handler: async (ctx) => {
        const slug = ctx.argsList[0];
        if (!slug) return { swallow: true, reply: 'Usage: /draft <slug>' };
        const draft = await learning.getDraft(slug);
        if (!draft) return { swallow: true, reply: `Draft not found: ${slug}` };
        const name = path.basename(draft.path).replace(/\.(md|ya?ml)$/, '');
        const pending = (await learning.pendingDrafts()).find((d) => d.slug === name);
        // Cap the body — chat surfaces choke on multi-KB blocks.
        // For a change to an existing skill, only what it changes.
        const body = shorten(draft.diff ?? draftBody(draft.content));
        return {
          swallow: true,
          reply: pending
            ? [`📝 ${pending.name}`, ...(pending.description ? [pending.description] : []), '', body].join(
                '\n',
              )
            : `${body}\n\n✅ Already saved as a skill.`,
          actions: pending
            ? [
                { label: '✅ Save', command: `/promote ${name}`, once: true },
                { label: '🗑 Discard', command: `/discard ${name}`, once: true },
              ]
            : [],
        };
      },
    });

    register({
      name: 'discard',
      description: 'Soft-delete a skill draft: /discard <slug>',
      handler: async (ctx) => {
        const slug = ctx.argsList[0];
        if (!slug) return { swallow: true, reply: 'Usage: /discard <slug>' };
        const result = await learning.discardDraft(slug);
        return {
          swallow: true,
          reply: result
            ? `🗑 Discarded: ${slug}`
            : `Draft not found: ${slug}`,
        };
      },
    });

    register({
      name: 'promote',
      description:
        'Save a skill draft, or every draft that passes the checks: /promote <slug> [--force] | /promote all',
      handler: async (ctx) => {
        const slug = ctx.argsList[0];
        if (!slug) return { swallow: true, reply: 'Usage: /promote <slug> [--force] | /promote all' };
        if (slug === 'all') {
          const result = await learning.promoteAllDrafts(options.workspacePath, {
            actor: ctx.userId,
            channel: ctx.channel,
          });
          return { swallow: true, ...describePromoteAll(result) };
        }
        const force = ctx.argsList.includes('--force');
        try {
          const result = await learning.promoteDraft(slug, options.workspacePath, {
            force,
            actor: ctx.userId,
            channel: ctx.channel,
          });
          if (result.diff) {
            return {
              swallow: true,
              reply: [
                result.stale
                  ? `${result.path} changed since this draft was made — re-run with --force to replace it.`
                  : `Refusing to overwrite ${result.path} — re-run with --force to apply.`,
                '',
                shorten(result.diff),
              ].join('\n'),
              actions: [
                { label: '♻️ Replace it', command: `/promote ${slug} --force`, once: true },
                { label: '🗑 Discard draft', command: `/discard ${slug}`, once: true },
              ],
            };
          }
          const verb = result.applied ? 'Changed' : result.alreadyExisted ? 'Overwrote' : 'Promoted';
          const applied = result.applied ? `\n\n${shorten(result.applied)}` : '';
          return {
            swallow: true,
            reply: `✅ ${verb} skill: ${path.basename(result.path, '.md')}${applied}`,
            actions: result.entryId
              ? [
                  {
                    label: '↩️ Undo',
                    command: `/skills rollback ${result.entryId}`,
                    once: true,
                  },
                ]
              : [],
          };
        } catch (error) {
          return {
            swallow: true,
            reply: `Promote failed: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      },
    });

    register({
      name: 'capture',
      description: 'Force-extract a skill from this session (bypasses the auto-gate)',
      handler: async (ctx) => {
        const stored = await options.sessions.get(ctx.sessionId);
        if (!stored) return { swallow: true, reply: 'No session to capture from.' };
        const draft = await learning.captureFromSession({
          sessionId: stored.id,
          userId: stored.userId,
          agentId: stored.agentName,
          messages: stored.messages,
          channel: stored.channel,
          force: true,
        });
        return {
          swallow: true,
          reply: draft
            ? `📝 Skill ready to save: ${draft.name}`
            : 'Nothing to capture — the session is too short.',
          actions: draft
            ? [
                { label: '✅ Save', command: `/promote ${draft.slug}`, once: true },
                { label: '🗑 Discard', command: `/discard ${draft.slug}`, once: true },
                { label: '👀 View', command: `/draft ${draft.slug}` },
              ]
            : [],
        };
      },
    });
  }

  return {
    list(): SlashCommand[] {
      return [...commands.values()];
    },
    register(cmd: SlashCommand): void {
      commands.set(cmd.name.toLowerCase(), cmd);
    },
    async dispatch(input, ctx): Promise<SlashCommandResult | null> {
      if (!input.startsWith('/')) return null;
      const [firstToken, ...rest] = input.slice(1).split(/\s+/);
      const cleaned = (firstToken ?? '').replace(/@\S+$/, '').toLowerCase();
      if (!cleaned) return null;
      const cmd = commands.get(cleaned);
      if (!cmd) return null;
      const argsList = rest.filter((s) => s.length > 0);
      const argsRaw = input.slice(1 + firstToken!.length).trim();
      return cmd.handler({ ...ctx, argsRaw, argsList });
    },
  };
}

/** Apply session-state changes returned by a command handler. */
export async function applySlashUpdate(
  sessions: SessionStore,
  sessionId: string,
  update: SlashCommandResult['updateSession'],
): Promise<void> {
  if (!update) return;
  const id = (update.reset && (await resetSession(sessions, sessionId))?.id) || sessionId;
  if (update.agentName) await sessions.update(id, { agentName: update.agentName });
}
