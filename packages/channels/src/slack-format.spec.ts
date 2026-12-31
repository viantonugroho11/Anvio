import { describe, expect, it } from 'vitest';
import { markdownToMrkdwn, slackInboundContent, slackMessageBody } from './slack-format.js';

describe('markdownToMrkdwn', () => {
  it.each([
    ['**Basics:**\n- Baca & cari', '*Basics:*\n• Baca &amp; cari'],
    ['## A **big** title', '*A big title*'],
    ['*em* and _em_ and ~~old~~', '_em_ and _em_ and ~old~'],
    ['**bold with `**code**` in it**', '*bold with `**code**` in it*'],
    ['[docs](https://x.dev/a_(b))', '<https://x.dev/a_(b)|docs>'],
    ['- [ ] todo\n- [x] done', '☐ todo\n☑ done'],
    ['> quoted **text**', '> quoted *text*'],
    ['2 * 3 * 4 and __init__.py', '2 * 3 * 4 and *init*.py'],
    ['```ts\nif (a < b) **x**\n```', '```\nif (a &lt; b) **x**\n```'],
    ['ask <@U123>', 'ask <@U123>'],
    ['<!channel> hi', '&lt;!channel&gt; hi'],
  ])('%j becomes %j', (markdown, mrkdwn) => {
    expect(markdownToMrkdwn(markdown)).toBe(mrkdwn);
  });

  it('lines up a table in a code block and keeps the text around it', () => {
    const table = 'Before\n| Name | Qty |\n|:--|--:|\n| **Apple** | 10 |\n| Fig | 2 |\nAfter';
    expect(markdownToMrkdwn(table)).toBe(
      'Before\n```\nName  | Qty\n------|----\nApple | 10\nFig   | 2\n```\nAfter',
    );
  });
});

describe('slackMessageBody', () => {
  it('sends Markdown as a native block, with text for notifications', () => {
    expect(slackMessageBody('**Hi**')).toEqual({
      text: '*Hi*',
      blocks: [{ type: 'markdown', text: '**Hi**' }],
    });
  });

  it('uses text alone for a mention, but not for one inside code', () => {
    expect(slackMessageBody('Hi <@U123>')).toEqual({ text: 'Hi <@U123>' });
    expect(slackMessageBody('write `<@U123>`').blocks).toBeDefined();
  });
});

describe('slackInboundContent', () => {
  it('decodes links and characters, and keeps user mentions', () => {
    const text = '<@U1> a &lt; b &amp;&amp; <https://x.dev|docs> <https://y.dev> <#C1|general>';
    expect(slackInboundContent(text, undefined, undefined)).toBe(
      '<@U1> a < b && [docs](https://x.dev) https://y.dev #general',
    );
  });

  it('reads tables from blocks and attachments', () => {
    const rich = {
      type: 'rich_text',
      elements: [
        {
          type: 'rich_text_section',
          elements: [
            { type: 'user', user_id: 'U1' },
            { type: 'text', text: ' a|b' },
          ],
        },
      ],
    };
    const table = {
      type: 'table',
      rows: [
        [
          { type: 'raw_text', text: 'Who' },
          { type: 'raw_text', text: 'Qty' },
        ],
        [rich, { type: 'raw_number', value: 1250, text: '1,250' }],
      ],
    };
    const markdown = '| Who | Qty |\n| --- | --- |\n| <@U1> a\\|b | 1,250 |';
    expect(slackInboundContent('see', [table], undefined)).toBe(`see\n\n${markdown}`);
    expect(slackInboundContent('', [], [{ fallback: '[no preview]', blocks: [table] }])).toBe(
      markdown,
    );
  });

  it('quotes a shared message with its author', () => {
    expect(slackInboundContent('look', [], [{ author_name: 'Vian', text: 'one\ntwo' }])).toBe(
      'look\n\n[Shared message from Vian:]\n> one\n> two',
    );
  });
});
