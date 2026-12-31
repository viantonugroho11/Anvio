/**
 * Translates between Markdown, which agents read and write, and the formats Slack uses:
 * mrkdwn for text, Block Kit for the rest.
 */

const FENCE = /^\s*(`{3,}|~{3,})/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const INLINE = new RegExp(
  [
    '(`+)(.+?)\\1', // 1-2: code
    '!?\\[([^\\]]+)\\]\\(([^()\\s]+(?:\\([^()\\s]*\\)[^()\\s]*)*)\\)', // 3-4: link or image
    '(<(?:[@#][A-Z0-9]+(?:\\|[^>]*)?|https?:[^>\\s]+)>)', // 5: mention, channel or bare link
    '\\*\\*((?:`[^`]*`|[^`])+?)\\*\\*', // 6: bold, which may hold code
    '(?<!\\w)__(.+?)__(?!\\w)', // 7: bold
    '~~(.+?)~~', // 8: strikethrough
    '(?<![\\w*])\\*(?![\\s*])(.+?)(?<![\\s*])\\*(?![\\w*])', // 9: italic
  ].join('|'),
  'g',
);

/** `&`, `<` and `>` are control characters in mrkdwn; unescaped, `<!channel>` pings everyone. */
export function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inlineToMrkdwn(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += escapeText(text.slice(last, m.index));
    last = m.index + m[0].length;
    const bold = m[6] ?? m[7];
    if (m[2] !== undefined) out += `\`${escapeText(m[2])}\``;
    else if (m[4] !== undefined) out += `<${escapeText(m[4])}|${escapeText(m[3]!)}>`;
    else if (m[5] !== undefined) out += m[5];
    else if (bold !== undefined) out += `*${inlineToMrkdwn(bold)}*`;
    else if (m[8] !== undefined) out += `~${inlineToMrkdwn(m[8])}~`;
    else out += `_${inlineToMrkdwn(m[9]!)}_`;
  }
  return out + escapeText(text.slice(last));
}

function isTableStart(lines: string[], index: number): boolean {
  const divider = lines[index + 1];
  return (
    lines[index]!.includes('|') &&
    divider !== undefined &&
    divider.includes('|') &&
    TABLE_DIVIDER.test(divider)
  );
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) =>
      cell
        .trim()
        .replace(/\\\|/g, '|')
        .replace(/\*\*|`/g, ''),
    );
}

/** mrkdwn has no tables, so the columns are lined up in a code block. */
function tableToMrkdwn(rows: string[][]): string {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  }
  const render = (row: string[]) =>
    widths
      .map((width, i) => (row[i] ?? '').padEnd(width))
      .join(' | ')
      .trimEnd();
  const [header = [], ...body] = rows;
  const divider = widths.map((width) => '-'.repeat(width)).join('-|-');
  return `\`\`\`\n${escapeText([render(header), divider, ...body.map(render)].join('\n'))}\n\`\`\``;
}

function lineToMrkdwn(line: string): string {
  const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*$/.exec(line);
  if (heading) return `*${inlineToMrkdwn(heading[1]!.replace(/\*\*|__/g, ''))}*`;
  if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) return '──────────';
  const quote = /^\s{0,3}>\s?(.*)$/.exec(line);
  if (quote) return `> ${lineToMrkdwn(quote[1]!)}`;
  const item = /^(\s*)[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line);
  if (item) {
    const marker = item[2] === undefined ? '•' : item[2] === ' ' ? '☐' : '☑';
    return `${item[1]}${marker} ${inlineToMrkdwn(item[3]!)}`;
  }
  return inlineToMrkdwn(line);
}

export function markdownToMrkdwn(markdown: string): string {
  const lines = markdown.split('\n');
  const out: string[] = [];
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const marker = FENCE.exec(line)?.[1];
    if (fence) {
      const closes = marker?.startsWith(fence) && line.trim() === marker;
      if (closes) fence = undefined;
      out.push(closes ? '```' : escapeText(line));
    } else if (marker) {
      fence = marker;
      // Slack would show the language as the first line of the code.
      out.push('```');
    } else if (isTableStart(lines, i)) {
      const rows = [tableCells(line)];
      for (i += 2; lines[i]?.includes('|'); i++) rows.push(tableCells(lines[i]!));
      i--;
      out.push(tableToMrkdwn(rows));
    } else {
      out.push(lineToMrkdwn(line));
    }
  }
  return out.join('\n');
}

type SlackOutboundBlock =
  | { type: 'markdown'; text: string }
  | { type: 'section'; expand: true; text: { type: 'mrkdwn'; text: string } }
  | { type: 'context'; elements: Array<{ type: 'mrkdwn'; text: string }> };

export interface SlackMessageBody {
  text: string;
  blocks?: SlackOutboundBlock[];
}

/** What one `section` block takes. */
const MAX_SECTION_LENGTH = 3000;

/**
 * The `markdown` block renders headings, lists, code and tables natively. Slack does not
 * document mentions in it, so a message with one goes out as mrkdwn, where they work.
 */
export function slackMessageBody(markdown: string): SlackMessageBody {
  const text = markdownToMrkdwn(markdown);
  const prose = markdown.replace(/(`{3,}|~{3,})[\s\S]*?\1/g, '').replace(/`[^`\n]*`/g, '');
  if (/<[@#][A-Z0-9]+(\|[^>]*)?>/.test(prose)) return { text };
  return { text, blocks: [{ type: 'markdown', text: markdown }] };
}

/** Adds a small grey line under the message. */
export function withFootnote(body: SlackMessageBody, footnote: string): SlackMessageBody {
  const context = {
    type: 'context' as const,
    elements: [{ type: 'mrkdwn' as const, text: footnote }],
  };
  if (body.blocks) return { ...body, blocks: [...body.blocks, context] };
  if (body.text.length > MAX_SECTION_LENGTH) return { text: `${body.text}\n\n${footnote}` };
  const section = {
    type: 'section' as const,
    expand: true as const,
    text: { type: 'mrkdwn' as const, text: body.text },
  };
  return { text: body.text, blocks: [section, context] };
}

export interface SlackElement {
  type?: string;
  text?: string | { text?: string };
  value?: number;
  url?: string;
  user_id?: string;
  channel_id?: string;
  name?: string;
  range?: string;
  fallback?: string;
  elements?: SlackElement[];
}

export interface SlackBlock {
  type?: string;
  rows?: SlackElement[][];
}

export interface SlackMessageAttachment {
  author_name?: string;
  title?: string;
  text?: string;
  fallback?: string;
  blocks?: SlackBlock[];
}

function elementText(element: SlackElement): string {
  if (element.elements) {
    const separator = element.type === 'rich_text' || element.type === 'rich_text_list' ? ' ' : '';
    return element.elements.map(elementText).join(separator);
  }
  const text = typeof element.text === 'string' ? element.text : element.text?.text;
  switch (element.type) {
    case 'link':
      return text ? `[${text}](${element.url})` : (element.url ?? '');
    case 'user':
      return `<@${element.user_id}>`;
    case 'channel':
      return `<#${element.channel_id}>`;
    case 'emoji':
      return `:${element.name}:`;
    case 'broadcast':
      return `@${element.range}`;
    default:
      return text ?? element.fallback ?? (element.value === undefined ? '' : String(element.value));
  }
}

function tableToMarkdown(rows: SlackElement[][]): string {
  const lines = rows.map((row) => {
    const cells = row.map((cell) =>
      elementText(cell ?? {})
        .replace(/\s*\n\s*/g, ' ')
        .replace(/\|/g, '\\|'),
    );
    return `| ${cells.join(' | ')} |`;
  });
  lines.splice(1, 0, `|${' --- |'.repeat(rows[0]?.length ?? 0)}`);
  return lines.join('\n');
}

function tablesIn(blocks: SlackBlock[] | undefined): string[] {
  return (blocks ?? []).flatMap((block) =>
    block.type === 'table' && block.rows?.length ? [tableToMarkdown(block.rows)] : [],
  );
}

/** Links and escaped characters as Markdown. User mentions stay, so the agent can reuse them. */
export function mrkdwnToMarkdown(text: string): string {
  return text
    .replace(
      /<((?:https?|mailto|tel):[^>|]+)(?:\|([^>]*))?>/g,
      (_, url: string, label?: string) => {
        const target = url.replace(/^(mailto|tel):/, '');
        return !label || label === target ? target : `[${label}](${url})`;
      },
    )
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** What the agent reads: the text, then tables and shared messages, which `text` leaves out. */
export function slackInboundContent(
  text: string,
  blocks: SlackBlock[] | undefined,
  attachments: SlackMessageAttachment[] | undefined,
): string {
  const parts = [mrkdwnToMarkdown(text), ...tablesIn(blocks)];
  for (const attachment of attachments ?? []) {
    const tables = tablesIn(attachment.blocks);
    // With a table, `fallback` only says that the content cannot be shown.
    const body = attachment.text || (tables.length > 0 ? '' : attachment.fallback);
    if (body) {
      const from = attachment.author_name ?? attachment.title;
      const quoted = mrkdwnToMarkdown(body).replace(/^/gm, '> ');
      parts.push(`[Shared message${from ? ` from ${from}` : ''}:]\n${quoted}`);
    }
    parts.push(...tables);
  }
  return parts.filter((part) => part.trim()).join('\n\n');
}
