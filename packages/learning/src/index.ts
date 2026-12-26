import type {
  ChatMessage,
  CuratedMemoryPort,
  MemoryProvider,
  ModelProvider,
  SkillLedgerPort,
  SoulDefinition,
} from '@anvio/core';
import {
  SkillEvolutionWriter,
  type PendingDraft,
  type PromoteAllResult,
  type PromoteDraftOptions,
  type PromoteDraftResult,
  type SkillDraftInput,
} from './skill-evolution.js';
import { SkillEvolutionSummarizer } from './skill-evolution-summarizer.js';
import { isUsableModelProvider } from './llm-json.js';
import { MemoryNudgeEngine, TOOL_RESULT_PREFIX, type MemoryNudgeResult } from './memory-nudge.js';
import { MemoryReviewer } from './memory-review.js';
import { SessionSummarizer } from './session-summarizer.js';
import { SessionSummaryJob, type SessionSummaryJobResult } from './session-summary-job.js';
import type { ToolOutcome } from './tool-use-buffer.js';
import type { StaleSessionInput } from './session-summary-job.js';

export interface LearningEngineOptions {
  modelProvider?: ModelProvider;
  /** Optional model override for summarization calls. */
  model?: string;
  /** Records published skills. Without it, nothing is published without review. */
  ledger?: SkillLedgerPort;
  /** The memory blocks a review edits. Without it, facts come from simple patterns. */
  curatedMemory?: CuratedMemoryPort;
  /** Skills the runtime does not read from `skills/<slug>.md`; a review leaves them alone. */
  hiddenSkills?: () => Promise<string[]>;
}

/** Memory providers that keep per-session episodic timelines (gbrain, ADR 0035). */
export interface EpisodicMemory {
  consolidateSession(
    sessionId: string,
    summarize: (messages: ChatMessage[]) => Promise<string>,
  ): Promise<string | null>;
}

export interface SessionLearningInput {
  sessionId: string;
  userId: string;
  agentId: string;
  messages: ChatMessage[];
  soul?: SoulDefinition;
  /** Chat channel the session ran on. Recorded in draft frontmatter (#56). */
  channel?: string;
  /** Recent tool use, reviewed together with the conversation (ADR-0041). */
  toolOutcomes?: ToolOutcome[];
  /** The session has used enough tools since its last skill review. */
  skillReviewDue?: boolean;
  /** Skills the session used; a review prefers improving these. */
  activeSkills?: string[];
  /** User turns since the last memory review, and whether that is enough for the next. */
  memoryReview?: { turns: number; due: boolean };
}

/**
 * Auto-drafting needs at least one full exchange plus a follow-up to have
 * any repeatable shape in it. Below that the "pattern" is a greeting
 * (issue #64). The explicit `/capture` path has no floor — the human asked.
 */
const MIN_MESSAGES_FOR_AUTO_DRAFT = 4;

export interface SessionLearningResult {
  memoryNudge: { factsStored: number; facts: string[] };
  /** A memory review ran, with or without changes, so its counter starts over. */
  memoryReviewed?: boolean;
  /** Why a memory review that was due did not finish; the next one tries again. */
  memoryReviewError?: string;
  sessionSummary?: { summary: string; stored: boolean; source?: 'llm' | 'rules' };
  /** A skill review ran, with or without a draft, so its counter starts over. */
  skillReviewed?: boolean;
  /** `patches` and `diff` are set for a change to an existing skill. */
  skillDraft?: {
    path: string;
    slug: string;
    name?: string;
    description?: string;
    patches?: string;
    diff?: string;
  };
  /** Set when the draft was also published (`requireApproval: false`). */
  promotedPath?: string;
  /** Ledger entry to roll back to undo the publishing. */
  promotedEntryId?: string;
  /** Why a draft that should have been published was not. */
  publishError?: string;
  skipped?: string;
}

export class LearningEngine {
  private readonly memory: MemoryProvider;
  private readonly nudge: MemoryNudgeEngine;
  private readonly memoryReviewer?: MemoryReviewer;
  private readonly skillWriter: SkillEvolutionWriter;
  private readonly summarizer: SessionSummarizer;
  private readonly skillSummarizer: SkillEvolutionSummarizer;
  private readonly workspaceRoot: string;
  private readonly summarizerOptions: LearningEngineOptions;

  constructor(
    memory: MemoryProvider,
    workspaceRoot: string,
    options: LearningEngineOptions = {},
  ) {
    this.memory = memory;
    this.workspaceRoot = workspaceRoot;
    this.summarizerOptions = options;
    this.nudge = new MemoryNudgeEngine(memory);
    if (
      options.curatedMemory &&
      options.modelProvider &&
      isUsableModelProvider(options.modelProvider)
    ) {
      this.memoryReviewer = new MemoryReviewer(
        options.curatedMemory,
        options.modelProvider,
        options.model,
      );
    }
    this.skillWriter = new SkillEvolutionWriter(
      `${workspaceRoot}/skills/_drafts`,
      options.ledger,
    );
    this.summarizer = new SessionSummarizer(memory, options);
    this.skillSummarizer = new SkillEvolutionSummarizer(options.modelProvider, options.model);
  }

  /**
   * ADR 0035: fold episodic gbrain timelines into consolidated facts. Sessions whose
   * soul has `evolution.allowAutoUpdate: false` are skipped, the same gate as the
   * session-end loop. No-op for memory providers without episodic timelines.
   */
  async consolidateEpisodic(
    sessions: Array<{ sessionId: string; soul?: SoulDefinition }>,
  ): Promise<{ consolidated: number; skipped: number }> {
    const memory = this.memory as MemoryProvider & Partial<EpisodicMemory>;
    if (typeof memory.consolidateSession !== 'function') {
      return { consolidated: 0, skipped: sessions.length };
    }
    let consolidated = 0;
    let skipped = 0;
    for (const { sessionId, soul } of sessions) {
      if (soul?.spec.evolution && !soul.spec.evolution.allowAutoUpdate) {
        skipped++;
        continue;
      }
      try {
        const summary = await memory.consolidateSession(
          sessionId,
          async (messages) => (await this.summarizer.summarize(messages)).summary,
        );
        if (summary) consolidated++;
        else skipped++;
      } catch {
        // Consolidation is background work; one bad session must not stop the rest.
        skipped++;
      }
    }
    return { consolidated, skipped };
  }

  async onSessionCompleted(input: SessionLearningInput): Promise<SessionLearningResult> {
    const evolution = input.soul?.spec.evolution;
    if (evolution && !evolution.allowAutoUpdate) {
      return {
        memoryNudge: { factsStored: 0, facts: [] },
        skipped: 'soul evolution disabled',
      };
    }
    const shouldReview = shouldReviewSkills(input, evolution?.captureOn ?? 'auto');

    const memory = await this.learnFacts(input);

    const sessionSummary = await this.summarizer.summarizeAndStore(
      input.sessionId,
      input.userId,
      input.messages,
    );

    let skillDraft: SessionLearningResult['skillDraft'];
    let published: Pick<
      SessionLearningResult,
      'promotedPath' | 'promotedEntryId' | 'publishError'
    > = {};
    // Publishing is opt-in: only a soul that explicitly sets `requireApproval: false`
    // gets its drafts promoted. No soul means no policy, so the draft waits for
    // review (audit T-001).
    const publish = evolution?.requireApproval === false;
    const toolOutcomes = input.toolOutcomes ?? [];
    const proposal = shouldReview
      ? await this.skillSummarizer.fromSession(
          { sessionId: input.sessionId, agentId: input.agentId, messages: input.messages },
          // A `/capture` marker is a request, so a short message must not hide it.
          {
            due: input.skillReviewDue || hasCaptureMention(input.messages),
            toolOutcomes,
            skills: await this.skillWriter.reviewableSkills(`${this.workspaceRoot}/skills`, {
              sessionId: input.sessionId,
              activeSkills: input.activeSkills ?? [],
              hidden: (await this.summarizerOptions.hiddenSkills?.()) ?? [],
              publish,
            }),
          },
        )
      : null;

    if (proposal && 'skill' in proposal) {
      skillDraft = await this.skillWriter.proposePatch(`${this.workspaceRoot}/skills`, proposal, {
        sessionId: input.sessionId,
        agentId: input.agentId,
        channel: input.channel,
        userId: input.userId,
      });
    } else if (proposal) {
      const draftInput: SkillDraftInput = {
        slug: skillSlug(proposal.topic, input.agentId),
        sessionId: input.sessionId,
        agentId: input.agentId,
        topic: proposal.topic,
        instructions: proposal.instructions,
        sourceExcerpt: proposal.sourceExcerpt,
        description: proposal.description,
        tags: proposal.tags,
        sourceChannel: input.channel,
        sourceUserId: input.userId,
        sourceMessages: input.messages.length,
      };
      // A session can go quiet, resume and go quiet again, so keep rewriting
      // its own draft rather than stacking one file each time (issue #64).
      const draft = await this.skillWriter.proposeDraft(draftInput, { replaceForSession: true });
      const { metadata, spec } = draft.definition;
      skillDraft = {
        path: draft.path,
        slug: metadata.slug,
        name: spec.name,
        description: spec.description,
      };
    }

    if (skillDraft && publish) {
      try {
        const promoted = await this.promoteDraft(skillDraft.slug, this.workspaceRoot, {
          actor: `learning:${input.agentId}`,
          channel: input.channel,
          unattended: true,
        });
        // A diff means a different skill holds that name and nothing was written.
        if (promoted.diff === undefined) {
          published = { promotedPath: promoted.path, promotedEntryId: promoted.entryId };
        }
      } catch (error) {
        // The draft is still there to review.
        published = { publishError: error instanceof Error ? error.message : String(error) };
      }
    }

    return { ...memory, sessionSummary, skillReviewed: shouldReview, skillDraft, ...published };
  }

  private async learnFacts(
    input: SessionLearningInput,
  ): Promise<{ memoryNudge: MemoryNudgeResult; memoryReviewed?: boolean; memoryReviewError?: string }> {
    const { memoryReview } = input;
    if (!this.memoryReviewer || !memoryReview) {
      return {
        memoryNudge: await this.nudge.nudgeFromSession(
          input.sessionId,
          input.userId,
          input.messages,
        ),
      };
    }
    const none = { factsStored: 0, facts: [] };
    const recent = lastUserTurns(input.messages, memoryReview.turns);
    // "Remember that …" does not wait: a short session never reaches the interval.
    const due = memoryReview.due || this.nudge.extractFacts(recent).length > 0;
    if (!due) return { memoryNudge: none, memoryReviewed: false };
    try {
      const facts = await this.memoryReviewer.review({
        sessionId: input.sessionId,
        userId: input.userId,
        messages: recent,
        toolOutcomes: input.toolOutcomes ?? [],
      });
      return { memoryNudge: { factsStored: facts.length, facts }, memoryReviewed: true };
    } catch (error) {
      // The summary and the skill review do not depend on this.
      return {
        memoryNudge: none,
        memoryReviewed: false,
        memoryReviewError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  listDrafts(): Promise<string[]> {
    return this.skillWriter.listDrafts();
  }

  pendingDrafts(): Promise<PendingDraft[]> {
    return this.skillWriter.pendingDrafts();
  }

  getDraft(slug: string) {
    return this.skillWriter.getDraft(slug);
  }

  discardDraft(slug: string) {
    return this.skillWriter.discardDraft(slug);
  }

  pruneDrafts(olderThanMs: number) {
    return this.skillWriter.pruneDrafts(olderThanMs);
  }

  /**
   * Write an agent-authored skill draft (ADR-0036 `skill_manage create`).
   * It lands in `_drafts` like learning-loop output, so going live still needs
   * `promoteDraft` — the same review step every other draft passes through.
   */
  createDraft(input: {
    slug: string;
    sessionId: string;
    agentId: string;
    instructions: string;
    description?: string;
    tags?: string[];
  }): Promise<{ path: string; slug: string }> {
    return this.skillWriter
      .proposeDraft({
        slug: input.slug,
        sessionId: input.sessionId,
        agentId: input.agentId,
        topic: input.description ?? input.slug,
        instructions: input.instructions,
        sourceExcerpt: '(authored by agent via skill_manage)',
        description: input.description,
        tags: input.tags,
      })
      .then((draft) => ({ path: draft.path, slug: draft.definition.metadata.slug }));
  }

  /**
   * Promote a draft to workspace/skills. Returns { path, alreadyExisted,
   * diff? }. When the target already exists and differs, the write is
   * refused unless `force: true` and `diff` carries the change so the
   * caller can render it (issue #56 (nice-to-have)).
   */
  promoteDraft(
    slug: string,
    workspaceRoot: string,
    options: PromoteDraftOptions = {},
  ): Promise<PromoteDraftResult> {
    return this.skillWriter.promoteDraft(slug, `${workspaceRoot}/skills`, options);
  }

  /** Save every pending draft that passes the checks for publishing without review. */
  promoteAllDrafts(
    workspaceRoot: string,
    options: Pick<PromoteDraftOptions, 'actor' | 'channel'> = {},
  ): Promise<PromoteAllResult> {
    return this.skillWriter.promoteAll(`${workspaceRoot}/skills`, options);
  }

  /**
   * Force-extract a draft from a specific session, bypassing
   * `SkillEvolutionSummarizer.shouldCreate`. This is the "human wanted it
   * regardless" path from issue #56 (e) — surfaced as
   * `anvio learning promote-session <sid> --force` and the `/capture`
   * slash command. Returns null when the LLM cannot even scrape a topic.
   */
  async captureFromSession(input: {
    sessionId: string;
    userId: string;
    agentId: string;
    messages: ChatMessage[];
    channel?: string;
    force?: boolean;
  }): Promise<{ path: string; slug: string; name: string } | null> {
    const proposal = await this.skillSummarizer.fromSession(
      { sessionId: input.sessionId, agentId: input.agentId, messages: input.messages },
      { force: input.force ?? true },
    );
    if (!proposal) return null;
    const draft = await this.skillWriter.proposeDraft({
      slug: skillSlug(proposal.topic, input.agentId),
      sessionId: input.sessionId,
      agentId: input.agentId,
      topic: proposal.topic,
      instructions: proposal.instructions,
      sourceExcerpt: proposal.sourceExcerpt,
      description: proposal.description,
      tags: proposal.tags,
      sourceChannel: input.channel,
      sourceUserId: input.userId,
      sourceMessages: input.messages.length,
    });
    const { metadata, spec } = draft.definition;
    return { path: draft.path, slug: metadata.slug, name: spec.name };
  }

  /**
   * Extract a draft from an offline transcript that never ran inside
   * Anvio (issue #56 nice-to-have). Same shape as captureFromSession
   * with a synthetic session id so lineage still resolves.
   */
  async captureFromTranscript(input: {
    agentId: string;
    messages: ChatMessage[];
    sourceExcerpt?: string;
    sessionId?: string;
  }): Promise<{ path: string; slug: string } | null> {
    const sessionId = input.sessionId ?? `offline-${Date.now()}`;
    return this.captureFromSession({
      sessionId,
      userId: 'offline',
      agentId: input.agentId,
      messages: input.messages,
      force: true,
    });
  }

  async summarizeStaleSessions(
    sessions: StaleSessionInput[],
  ): Promise<SessionSummaryJobResult> {
    const job = new SessionSummaryJob(this.memory, this.summarizerOptions);
    return job.summarizeStaleSessions(sessions);
  }
}

/**
 * Whether this session gets a skill review now (`evolution.captureOn`). The
 * explicit `captureFromSession` path does not go through here.
 */
function shouldReviewSkills(
  input: SessionLearningInput,
  captureOn: SoulDefinition['spec']['evolution']['captureOn'],
): boolean {
  const longEnough = input.messages.length >= MIN_MESSAGES_FOR_AUTO_DRAFT;
  const mentioned = longEnough && hasCaptureMention(input.messages);
  const due = input.skillReviewDue === true;
  switch (captureOn) {
    case 'always':
      return longEnough || due;
    case 'auto':
      return due || mentioned;
    case 'mention':
      return mentioned;
    case 'manual':
      return false;
  }
}

/** The messages from the start of the last `turns` user turns. */
function lastUserTurns(messages: ChatMessage[], turns: number): ChatMessage[] {
  if (turns <= 0) return [];
  let left = turns;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== 'user' || TOOL_RESULT_PREFIX.test(message.content)) continue;
    if (--left === 0) return messages.slice(i);
  }
  return messages;
}

/** Short enough for a chat button that carries a command with the name in it. */
const MAX_SLUG_LENGTH = 40;

/**
 * A skill is named by its topic: named by the agent, every skill it learns would
 * claim one file. Falls back to the agent when the topic has no Latin letters.
 */
function skillSlug(topic: string, agentId: string): string {
  const words = toSlug(topic).split('-').filter(Boolean);
  let slug = (words.shift() ?? `${toSlug(agentId)}-skill`).slice(0, MAX_SLUG_LENGTH);
  for (const word of words) {
    if (slug.length + 1 + word.length > MAX_SLUG_LENGTH) break;
    slug += `-${word}`;
  }
  return slug;
}

function toSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * True when any message body contains a `/capture` marker (whitespace-
 * separated). Used by the `captureOn: mention` gate — the user asked for
 * this session to be extracted, don't second-guess.
 */
export function hasCaptureMention(messages: ChatMessage[]): boolean {
  return messages.some((m) => /(^|\s)\/capture(\s|$)/i.test(m.content ?? ''));
}

export {
  SkillEvolutionWriter,
  draftBody,
  type PendingDraft,
  type PromoteAllResult,
} from './skill-evolution.js';
export { SkillEvolutionSummarizer } from './skill-evolution-summarizer.js';
export { MemoryNudgeEngine } from './memory-nudge.js';
export { SessionSummarizer } from './session-summarizer.js';
export { SessionSummaryJob, type SessionSummaryJobResult } from './session-summary-job.js';
export { ToolUseBuffer, type ToolOutcome, type ToolUseBufferOptions } from './tool-use-buffer.js';
