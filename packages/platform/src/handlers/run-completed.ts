import type {
  AgentDefinition,
  ChannelType,
  OutboundMessage,
  SessionStore,
  SoulDefinition,
  StoredSession,
} from '@anvio/core';
import { MEMORY_REVIEW_COUNT_KEY, SKILL_REVIEW_COUNT_KEY } from '@anvio/core';
import {
  hasCaptureMention,
  type LearningEngine,
  type SessionLearningResult,
  type ToolUseBuffer,
} from '@anvio/learning';
import type { SessionIdleQueue } from '../session-idle-queue.js';
import type { TokenUsageAudit } from '../token-usage-audit.js';

/**
 * Channels that show a picker where /promote and /discard mean something.
 * Kept in sync with CHAT_CHANNELS in gateway-worker.ts — one list per concern
 * (task_completed suppression vs draft-prompt eligibility), currently the same set.
 */
export const CHAT_CHANNELS_FOR_DRAFT_PROMPT: ReadonlySet<string> = new Set([
  'telegram',
  'discord',
  'slack',
  'whatsapp',
  'web-chat',
  'cli',
  'matrix',
  'teams',
  'mattermost',
]);

export interface AgentRunCompletedEventData {
  sessionId: string;
  content?: string;
  channel?: string;
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
  provider?: string;
  model?: string;
}

export interface RunCompletedHandlerDeps {
  sessions: Pick<SessionStore, 'get'>;
  loadAgent: (name: string) => Promise<AgentDefinition>;
  tokenUsageAudit: Pick<TokenUsageAudit, 'record'>;
  /** The soul whose evolution policy gates learning for this agent's runs. */
  resolveLearningSoul: (agentId: string) => Promise<SoulDefinition | undefined>;
  learningEngine: Pick<LearningEngine, 'onSessionCompleted'>;
  /** Skills the session used, which a review prefers improving. */
  activeSkills?: (sessionId: string) => string[];
  /** Delays the learning loop until the session is quiet or a review is due; omitted, it runs per turn. */
  learningQueue?: Pick<SessionIdleQueue, 'touch'>;
  /** Counts tool use towards the next skill review; omitted, reviews never come due. */
  toolReview?: {
    buffer: ToolUseBuffer;
    /** Tool calls between reviews; 0 turns them off. */
    interval: number;
    saveCount: (sessionId: string, count: number) => Promise<void>;
  };
  /** Counts turns towards the next memory review; omitted, facts come from simple patterns. */
  memoryReview?: {
    /** User turns between reviews; 0 turns them off. */
    interval: number;
    saveCount: (sessionId: string, count: number) => Promise<void>;
    /** Channels where no person is talking. */
    skipChannels?: ReadonlySet<string>;
  };
  sendMessage: (channel: ChannelType, sessionId: string, message: OutboundMessage) => Promise<void>;
  /** Provider recorded when neither the event nor the agent names one. */
  fallbackProviderId: string;
  warn?: (message: string, error?: unknown) => void;
}

/**
 * Work after a successful run: token accounting at once; the learning loop, and an
 * in-channel prompt when it drafted a skill, once the session is quiet (issue #64).
 *
 * Extracted from `createPlatform`, where it was an inline closure that could only
 * be exercised by booting the whole platform (audit CQ-011).
 */
export function createRunCompletedHandler(deps: RunCompletedHandlerDeps) {
  const warn =
    deps.warn ??
    ((message: string, error?: unknown) =>
      console.warn(message, error instanceof Error ? error.message : (error ?? '')));

  return async (event: { data: unknown }): Promise<void> => {
    const data = event.data as AgentRunCompletedEventData;
    const stored = await deps.sessions.get(data.sessionId);
    if (!stored) return;

    if (data.usage && data.usage.totalTokens > 0) {
      // Prefer who actually served the run (router failover can change it); fall
      // back to the agent's configured provider. Recording the platform default
      // for every run attributed OpenAI/Gemini traffic to Anthropic (audit CQ-019).
      let configured: { provider?: string; model?: string } = {};
      try {
        const agent = await deps.loadAgent(stored.agentName);
        configured = { provider: agent.spec.model.provider, model: agent.spec.model.model };
      } catch (error) {
        warn(`[platform] token audit: agent "${stored.agentName}" not loadable`, error);
      }
      await deps.tokenUsageAudit.record({
        sessionId: stored.id,
        channel: data.channel ?? stored.channel,
        agentId: stored.agentName,
        userId: stored.userId,
        provider: data.provider ?? configured.provider ?? deps.fallbackProviderId,
        model: data.model ?? configured.model,
        usage: data.usage,
      });
    }

    await saveToolCount(stored);
    await countTurn(stored);

    // An explicit `/capture` is a request, so it does not wait for the session to end.
    const lastUserMessage = stored.messages.filter((m) => m.role === 'user').slice(-1);
    const learn = () => learnFromSession(stored.id);
    if (!deps.learningQueue) await learn();
    else {
      const now = hasCaptureMention(lastUserMessage);
      const due = !now && (await isReviewDue(stored.id));
      await deps.learningQueue.touch(stored.id, learn, { now, due });
    }
  };

  /** Saved per run, not per tool call, so nothing writes the session during a turn. */
  async function saveToolCount(stored: StoredSession): Promise<void> {
    if (!deps.toolReview) return;
    const saved = readCount(stored, SKILL_REVIEW_COUNT_KEY);
    const count = deps.toolReview.buffer.settleCount(stored.id, saved);
    if (count === saved) return;
    try {
      await deps.toolReview.saveCount(stored.id, count);
    } catch (error) {
      warn(`[platform] could not save the tool count of session ${stored.id}`, error);
    }
  }

  /** A review that came due starts right after the reply; a mere summary can wait. */
  async function isReviewDue(sessionId: string): Promise<boolean> {
    const stored = await deps.sessions.get(sessionId);
    if (!stored) return false;
    const { toolReview, memoryReview } = deps;
    if (reached(readCount(stored, MEMORY_REVIEW_COUNT_KEY), memoryReview?.interval)) return true;
    if (!reached(readCount(stored, SKILL_REVIEW_COUNT_KEY), toolReview?.interval)) return false;
    // In the other modes the count is never used up, so every turn would look due.
    const mode = (await deps.resolveLearningSoul(stored.agentName))?.spec.evolution?.captureOn;
    return mode === undefined || mode === 'auto' || mode === 'always';
  }

  async function countTurn(stored: StoredSession): Promise<void> {
    const { memoryReview } = deps;
    if (!memoryReview || memoryReview.interval <= 0) return;
    if (memoryReview.skipChannels?.has(stored.channel)) return;
    try {
      await memoryReview.saveCount(stored.id, readCount(stored, MEMORY_REVIEW_COUNT_KEY) + 1);
    } catch (error) {
      warn(`[platform] could not save the turn count of session ${stored.id}`, error);
    }
  }

  async function learnFromSession(sessionId: string): Promise<void> {
    // Read again: more turns may have been added since this was scheduled.
    const stored = await deps.sessions.get(sessionId);
    if (!stored) return;
    const soul = await deps.resolveLearningSoul(stored.agentName);
    const { toolReview, memoryReview } = deps;
    const toolCount = readCount(stored, SKILL_REVIEW_COUNT_KEY);
    const turns = readCount(stored, MEMORY_REVIEW_COUNT_KEY);
    const learningResult = await deps.learningEngine.onSessionCompleted({
      sessionId: stored.id,
      userId: stored.userId,
      agentId: stored.agentName,
      messages: stored.messages,
      soul,
      channel: stored.channel,
      toolOutcomes: toolReview?.buffer.outcomes(stored.id),
      skillReviewDue: Boolean(
        toolReview && toolReview.interval > 0 && toolCount >= toolReview.interval,
      ),
      activeSkills: deps.activeSkills?.(stored.id),
      memoryReview:
        memoryReview && memoryReview.interval > 0
          ? { turns, due: turns >= memoryReview.interval }
          : undefined,
    });
    if (memoryReview && learningResult.memoryReviewed) {
      // Turns may have been added while the model was reading.
      const now = await deps.sessions.get(stored.id);
      const current = now ? readCount(now, MEMORY_REVIEW_COUNT_KEY) : turns;
      await memoryReview.saveCount(stored.id, Math.max(0, current - turns));
    }
    if (learningResult.memoryReviewError) {
      warn('[platform] memory review did not finish:', learningResult.memoryReviewError);
    }
    if (toolReview && learningResult.skillReviewed) {
      toolReview.buffer.clearOutcomes(stored.id);
      if (toolCount > 0) {
        const now = await deps.sessions.get(stored.id);
        const current = now ? readCount(now, SKILL_REVIEW_COUNT_KEY) : toolCount;
        await toolReview.saveCount(stored.id, Math.max(0, current - toolCount));
      }
    }

    if (learningResult.publishError) {
      warn('[platform] learned skill kept as a draft, not published:', learningResult.publishError);
    }

    // Prompt the user in-channel when the learning loop produced a draft
    // (issue #56 (b)); otherwise the draft lands silently on disk. Chat channels
    // only — non-chat surfaces have no picker to /promote from.
    const draft = learningResult.skillDraft;
    if (draft && CHAT_CHANNELS_FOR_DRAFT_PROMPT.has(stored.channel)) {
      try {
        await deps.sendMessage(stored.channel as ChannelType, stored.id, {
          sessionId: stored.id,
          type: 'done',
          ...describeLearned(learningResult),
        });
      } catch (error) {
        // Non-fatal — the draft is on disk regardless.
        warn(`[platform] could not announce skill draft in ${stored.channel}`, error);
      }
    }
  }
}

/** Tells the user what was learned, by its title, with what they can do about it. */
function describeLearned(
  result: SessionLearningResult,
): Required<Pick<OutboundMessage, 'content' | 'actions'>> {
  const draft = result.skillDraft!;
  const { slug, patches } = draft;
  const title = patches ?? draft.name ?? slug;
  const details = [
    ...(draft.description && !patches ? [draft.description] : []),
    ...(draft.diff ? [formatDiff(draft.diff)] : []),
  ];
  const view = { label: '👀 View', command: `/draft ${slug}` };
  if (result.promotedPath) {
    return {
      content: [
        `✨ ${patches ? 'Skill improved' : 'New skill learned'}: ${title}`,
        ...details,
      ].join('\n'),
      actions: [
        ...(patches ? [] : [view]),
        ...(result.promotedEntryId
          ? [
              {
                label: '↩️ Undo',
                command: `/skills rollback ${result.promotedEntryId}`,
                once: true,
              },
            ]
          : []),
      ],
    };
  }
  return {
    content: [
      `📝 ${patches ? 'Skill change' : 'Skill'} ready to save: ${title}`,
      ...details,
      ...(result.publishError ? [`Not published: ${result.publishError}`] : []),
    ].join('\n'),
    actions: [
      { label: '✅ Save', command: `/promote ${slug}`, once: true },
      { label: '🗑 Discard', command: `/discard ${slug}`, once: true },
      view,
    ],
  };
}

/** Longer diffs are cut; `/draft` shows more. */
const MAX_DIFF_CHARS = 1500;

function formatDiff(diff: string): string {
  const shown = diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n…` : diff;
  return ['```diff', shown.replace(/```/g, "'''"), '```'].join('\n');
}

function reached(count: number, interval = 0): boolean {
  return interval > 0 && count >= interval;
}

function readCount(stored: StoredSession, key: string): number {
  const count = stored.metadata?.[key];
  return typeof count === 'number' ? count : 0;
}
