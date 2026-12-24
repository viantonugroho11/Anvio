const FRONTMATTER = /^\uFEFF?\s*---\r?\n(?:[\s\S]*?\r?\n)?---(?=\r?\n|$)/;

/** Frontmatter exactly as written (empty if there is none), and the trimmed text after it. */
export function splitSkillMd(text: string): { head: string; body: string } {
  const head = FRONTMATTER.exec(text)?.[0] ?? '';
  return { head, body: text.slice(head.length).trim() };
}

/**
 * True for a skill the learning loop or an agent wrote (ADR-0041): its frontmatter
 * records the session it came from. Read as text, because older learned skills can
 * have frontmatter that does not parse.
 */
export function isLearnedSkill(text: string): boolean {
  const source = /^source:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m.exec(
    splitSkillMd(text).head,
  )?.[1];
  return source !== undefined && /^\s+sessionId:/m.test(source) && /^\s+capturedAt:/m.test(source);
}
