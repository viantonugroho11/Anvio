/** What reaches the model as system prompt: persona first, then the agent body (R-07). */
import { afterEach, describe, expect, it } from 'vitest';
import {
  bootE2E,
  personaMd,
  ProgrammableProvider,
  removeWorkspace,
  type E2EHarness,
} from './harness.js';

const agent = (frontmatter: string, body: string) =>
  `---\n${frontmatter}model:\n  provider: anthropic\n  model: scripted-model\n---\n\n${body}\n`;

let h: E2EHarness | undefined;
afterEach(async () => {
  await h?.shutdown();
  if (h) await removeWorkspace(h.workspacePath);
  h = undefined;
});

/** Run one turn; returns the system prompt the model got, or the failure shown to the user. */
async function turn(files: Record<string, string>) {
  const provider = new ProgrammableProvider(() => ({ text: 'ok' }));
  h = await bootE2E({ provider, files });
  const sessionId = await h.say('hi');
  const { text } = await h.reply(sessionId, 0, 10_000);
  return { reply: text, prompt: JSON.stringify(provider.requests[0] ?? null) };
}

describe('agent system prompt', () => {
  it('puts the agent body after the persona, and sends it to the model', async () => {
    const { prompt: sent } = await turn({
      'agents/e2e.md': agent('persona: calm\n', 'AGENT-RULE: no untested PRs.'),
      'personas/calm.md': personaMd('calm', 'PERSONA-TEXT'),
    });
    expect(sent.indexOf('PERSONA-TEXT')).toBeGreaterThan(-1);
    expect(sent.indexOf('AGENT-RULE')).toBeGreaterThan(sent.indexOf('PERSONA-TEXT'));
  }, 20_000);

  it('uses the persona named like the agent when none is given', async () => {
    const { prompt } = await turn({
      'agents/e2e.md': agent('', 'AGENT-RULE'),
      'personas/e2e.md': personaMd('e2e', 'SAME-NAME'),
    });
    expect(prompt).toMatch(/SAME-NAME[\s\S]*AGENT-RULE/);
  }, 20_000);

  it('works with only a body', async () => {
    const { prompt } = await turn({ 'agents/e2e.md': agent('', 'AGENT-RULE') });
    expect(prompt).toContain('AGENT-RULE');
  }, 20_000);

  it.each([
    [
      'a named persona that does not exist',
      { 'agents/e2e.md': agent('persona: typo\n', 'x') },
      /Persona not found: typo/,
    ],
    ['neither persona nor body', { 'agents/e2e.md': agent('', '') }, /Persona not found: e2e/],
    [
      'a persona file that is broken',
      { 'agents/e2e.md': agent('', 'x'), 'personas/e2e.md': '---\nbehavior: 5\n---\nx\n' },
      /Persona e2e is invalid/,
    ],
  ])(
    'still fails for %s',
    async (_label, files, message) => {
      const { reply, prompt } = await turn(files as unknown as Record<string, string>);
      expect(reply).toMatch(message);
      expect(prompt).toBe('null');
    },
    20_000,
  );
});
