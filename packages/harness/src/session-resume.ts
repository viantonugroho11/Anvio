import type { SessionStore } from '@anvio/core';

export interface SessionActivityRecord {
  sessionId: string;
  lastActiveAt: string;
}

export class SessionResumeTracker {
  constructor(
    private readonly sessions: SessionStore,
    private readonly idleMinutes: number,
  ) {}

  async recordActivity(sessionId: string, now = new Date()): Promise<void> {
    // `update` replaces `metadata` whole. Runs on every inbound message, so writing
    // only this key dropped vendor session handles, approvals and counters.
    const stored = await this.sessions.get(sessionId);
    await this.sessions.update(sessionId, {
      lastActiveAt: now.toISOString(),
      metadata: { ...stored?.metadata, harnessLastActiveAt: now.toISOString() },
    });
  }

  async isIdle(sessionId: string, now = new Date()): Promise<boolean> {
    const session = await this.sessions.get(sessionId);
    if (!session) return true;
    const last = new Date(session.lastActiveAt);
    const diffMs = now.getTime() - last.getTime();
    return diffMs > this.idleMinutes * 60_000;
  }
}
