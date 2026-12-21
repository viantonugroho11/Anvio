export function markdownToPlain(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

export function markdownToSlackMrkdwn(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/`([^`]+)`/g, '`$1`')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*');
}

/**
 * Telegram legacy-Markdown (`parse_mode: 'Markdown'`), which is what the
 * Telegram adapter sends with. Its syntax matches Slack mrkdwn: `*bold*`,
 * `_italic_`, `` `code` ``, and `[text](url)` links pass through untouched.
 *
 * It must NOT emit HTML — the adapter does not use `parse_mode: 'HTML'`, so
 * tags like `<code>` would render as literal text (see #130). Unbalanced
 * markers in arbitrary text are caught by the adapter's resend-as-plain
 * fallback, so this stays deliberately simple.
 */
export function markdownToTelegramMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/`([^`]+)`/g, '`$1`')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*');
}

export function markdownToDiscord(text: string): string {
  return markdownToPlain(text);
}

export function formatForChannel(channel: string, markdown: string): string {
  switch (channel) {
    case 'slack':
      return markdownToSlackMrkdwn(markdown);
    case 'telegram':
      return markdownToTelegramMarkdown(markdown);
    case 'discord':
      return markdownToDiscord(markdown);
    default:
      return markdownToPlain(markdown);
  }
}
