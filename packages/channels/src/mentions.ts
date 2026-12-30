export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * `<mention> /cmd` → `/cmd`. In a channel people address the bot before a command, but the
 * slash router only looks at messages that start with `/`. Other text keeps the mention.
 *
 * @param mention regex source that matches a mention of the bot
 */
export function stripMentionBeforeCommand(text: string, mention: string | undefined): string {
  if (!mention) return text;
  return new RegExp(`^\\s*(?:${mention})\\s*(/[\\s\\S]*)$`, 'i').exec(text)?.[1] ?? text;
}
