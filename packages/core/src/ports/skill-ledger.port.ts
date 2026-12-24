/** Who changed a skill, and why. Stored with the change (ADR-0041). */
export interface SkillChange {
  slug: string;
  action: 'new' | 'edit' | 'rm' | 'archive' | 'restore' | 'promote' | 'install' | 'upgrade' | 'rollback';
  actor: string;
  /** Session the change comes from; for `promote`, the one the draft was learned in. */
  sessionId?: string;
  channel?: string;
  approvalId?: string;
  reason?: string;
}

/** Log of skill changes that keeps the old content, so a change can be rolled back. */
export interface SkillLedgerPort {
  /**
   * Run a change a person asked for and log what it did. If the log cannot be
   * written the change still stands, without an `entryId`.
   */
  record<T>(change: SkillChange, apply: () => Promise<T>): Promise<{ result: T; entryId?: string }>;
  /**
   * Write `skills/<slug>.md` without a person involved. The change is logged first;
   * if that fails, this throws and nothing is written.
   */
  publish(change: SkillChange, content: string): Promise<{ entryId?: string }>;
}
