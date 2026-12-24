import { z } from 'zod';

export const soulIdentitySchema = z.object({
  role: z.string().optional(),
  description: z.string().optional(),
});

export const soulCommunicationStyleSchema = z.object({
  tone: z.string().default('professional'),
  format: z.string().default('clear and concise'),
});

export const soulRelationshipMemorySchema = z.object({
  provider: z.enum(['filesystem', 'sqlite', 'postgresql', 'qdrant', 'honcho']).default('filesystem'),
  path: z.string().default('relationship'),
});

export const soulEvolutionSchema = z.object({
  allowAutoUpdate: z.boolean().default(true),
  /**
   * Gates publishing of skills learned from tool use. Defaults to `true`: an
   * auto-published skill is built from raw tool output, which can carry prompt
   * injection (audit T-001). Set `false` to publish
   * every learned draft; the skill ledger can roll it back (ADR-0041).
   */
  requireApproval: z.boolean().default(true),
  /**
   * When to auto-draft skills from finished sessions (issue #56 (f), ADR-0041).
   *   - `auto`   — review after enough tool calls (`learning.skillReviewInterval`), or on a `/capture` marker
   *   - `always` — draft whenever `SkillEvolutionSummarizer.shouldCreate` returns true
   *   - `mention` — only draft when the session contained an explicit `/capture` marker
   *   - `manual`  — never draft automatically; only `anvio learning promote-session --force` / `/capture` produce drafts
   * `allowAutoUpdate: false` still wins — a soul with evolution off never drafts, regardless of this field.
   *
   * `always` is not the default because it drafts from every quiet session —
   * mostly one-off conversation that no reviewer would promote (issue #64).
   */
  captureOn: z.enum(['auto', 'always', 'mention', 'manual']).default('auto'),
});

export const soulSpecSchema = z.object({
  name: z.string().min(1),
  identity: soulIdentitySchema.prefault({}),
  values: z.array(z.string()).default([]),
  personality: z.array(z.string()).default([]),
  preferences: z.record(z.string(), z.string()).prefault({}),
  communicationStyle: soulCommunicationStyleSchema.prefault({}),
  longTermGoals: z.array(z.string()).default([]),
  behavioralTendencies: z.array(z.string()).default([]),
  relationshipMemory: soulRelationshipMemorySchema.prefault({}),
  evolution: soulEvolutionSchema.prefault({}),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

export const soulDefinitionSchema = z.object({
  apiVersion: z.literal('anvio.io/v1'),
  kind: z.literal('Soul'),
  metadata: z.object({
    slug: z.string().min(1),
    version: z.string().default('1.0.0'),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  }),
  spec: soulSpecSchema,
});

export type SoulDefinition = z.infer<typeof soulDefinitionSchema>;
export type SoulSpec = z.infer<typeof soulSpecSchema>;

export function parseSoulDefinition(input: unknown): SoulDefinition {
  return soulDefinitionSchema.parse(input);
}
