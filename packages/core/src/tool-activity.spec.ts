import { describe, expect, it } from 'vitest';
import { describeToolActivity } from './tool-activity.js';

const shell = (command: string) => describeToolActivity('Bash', { command });

describe('describeToolActivity', () => {
  it.each([
    ['Read', { file_path: '/srv/app/main.ts' }, 'reading main.ts'],
    ['Read', {}, 'reading a file'],
    ['anvio_tools__edit_file', { path: 'src/a.ts' }, 'editing a.ts'],
    ['mcp__anvio__anvio_tools__web_search', { query: 'x' }, 'searching the web'],
    ['anvio_tools__http_request', { url: 'https://u:p@api.dev/v1?key=s' }, 'calling api.dev'],
    ['anvio_tools__kanban_list', {}, 'using kanban list'],
    ['mcp__grafana__query_loki', {}, 'using query loki from grafana (MCP)'],
    ['mcp__anvio__anvio_mcp__grafana__query', {}, 'using query from grafana (MCP)'],
    ['anvio_mcp_call', { name: 'anvio_mcp__jira__search' }, 'using search from jira (MCP)'],
    ['constructor', {}, 'using constructor'],
  ])('%s %o', (name, args, expected) => {
    expect(describeToolActivity(name, args)).toBe(expected);
  });

  it('says nothing about the channel tools', () => {
    expect(describeToolActivity('mcp__anvio__anvio_channel__reply')).toBeUndefined();
  });

  it.each([
    [
      'curl -H "Authorization: Bearer s3cret" https://api.github.com/x?t=s3cret',
      'running curl to api.github.com',
    ],
    ['curl https://user:s3cret@host.dev/', 'running curl to host.dev'],
    ['cd "/srv/my app" && npm test', 'running npm'],
    ['TOKEN=s3cret B="s3cret two" /usr/bin/git push', 'running git'],
    ['sudo systemctl restart x', 'running systemctl'],
    ['TOKEN=$(cat s3cret) curl x', 'running a command'],
    ['TOKEN="a\\" s3cret" curl x', 'running a command'],
    ['"s3cret"', 'running a command'],
    ['', 'running a command'],
  ])('shows the program but no secret: %s', (command, expected) => {
    expect(shell(command)).toBe(expected);
    expect(shell(command)).not.toContain('s3cret');
  });
});
