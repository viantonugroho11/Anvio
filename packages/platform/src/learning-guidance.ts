import type { SoulDefinition } from '@anvio/core';

type Evolution = Pick<
  SoulDefinition['spec']['evolution'],
  'allowAutoUpdate' | 'captureOn' | 'requireApproval'
>;

/** What an agent without a soul gets; the learning loop applies the same defaults. */
const NO_SOUL: Evolution = { allowAutoUpdate: true, captureOn: 'auto', requireApproval: true };

/**
 * Tells an agent how its chats become skills. The learning loop runs outside the
 * turn, so an agent that is not told says the feature does not exist.
 */
export function renderLearningGuidance(
  evolution: Evolution = NO_SOUL,
  skillReviewInterval: number,
): string {
  const { allowAutoUpdate, captureOn, requireApproval } = evolution;
  const byToolCalls =
    captureOn === 'auto' && skillReviewInterval > 0
      ? `after about ${skillReviewInterval} tool calls in one chat, right after the reply`
      : undefined;
  const when = captureOn === 'always' ? 'whenever a chat goes quiet' : byToolCalls;
  const automatic = allowAutoUpdate && when;

  return [
    '## Skills learned from chats',
    automatic
      ? `Anvio can turn this chat into a skill by itself: it reviews the work ${when}. Not every review finds something worth keeping.`
      : 'Anvio does not turn chats into skills by itself with the current settings.',
    'The user can ask for it at any time by sending /capture as a message of its own.',
    automatic && !requireApproval
      ? 'Skills from automatic reviews are published at once. Those from /capture are drafts, which the user saves with /promote <slug>, or all at once with /promote all.'
      : 'The result is a draft: /drafts lists them, /draft <slug> shows one and /promote <slug> saves it as a skill; /promote all saves every draft that passes the checks.',
    'Drafts are not in skills_list, so an empty list does not mean that this does not work.',
    'Only the user can send these commands. Do not say that skills cannot come from chats, and correct it if this chat or a note says so.',
  ].join('\n');
}
