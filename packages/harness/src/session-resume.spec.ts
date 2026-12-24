import { describe, expect, it, vi } from 'vitest';
import type { SessionStore, StoredSession } from '@anvio/core';
import { SessionResumeTracker } from './session-resume.js';

describe('SessionResumeTracker', () => {
  it('keeps the metadata other parts of the platform stored on the session', async () => {
    const stored = {
      id: 's1',
      metadata: { vendorSessions: { 'claude-code': 'v1' }, skillReviewToolCount: 4 },
    } as unknown as StoredSession;
    const update = vi.fn(async (_id: string, patch: Partial<StoredSession>) => ({
      ...stored,
      ...patch,
    }));
    const sessions = { get: async () => stored, update } as unknown as SessionStore;

    await new SessionResumeTracker(sessions, 5).recordActivity('s1');

    expect(update.mock.calls[0]![1].metadata).toMatchObject({
      vendorSessions: { 'claude-code': 'v1' },
      skillReviewToolCount: 4,
      harnessLastActiveAt: expect.any(String),
    });
  });
});
