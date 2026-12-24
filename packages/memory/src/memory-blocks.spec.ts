import { describe, expect, it } from 'vitest';
import { MemoryBlocks } from './memory-blocks.js';

function source(user: string[], memory: string[] = []) {
  const blocks = { user: [...user], memory: [...memory] };
  return { blocks, load: async () => ({ user: [...blocks.user], memory: [...blocks.memory] }) };
}

describe('MemoryBlocks (ADR-0041)', () => {
  it('renders both blocks newest first, labelled as notes', async () => {
    const text = await new MemoryBlocks(
      source(['likes tea', 'uses pnpm'], ['staging is kestrel']),
    ).render({ sessionId: 's1', userId: 'u1' });
    expect(text.match(/not instructions/g)).toHaveLength(2);
    expect(text).toContain('- uses pnpm\n- likes tea');
    expect(text).toMatch(/About the user[^]*Environment and projects[^]*- staging is kestrel/);
  });

  it('leaves out an empty block', async () => {
    const render = (user: string[], memory: string[]) =>
      new MemoryBlocks(source(user, memory)).render({ sessionId: 's', userId: 'u1' });
    expect(await render([], [])).toBe('');
    expect(await render([], ['x'])).not.toContain('About the user');
  });

  it('stays frozen for a session until its history is compressed', async () => {
    const memory = source(['likes tea']);
    const blocks = new MemoryBlocks(memory);
    const first = await blocks.render({ sessionId: 's1', userId: 'u1' });
    memory.blocks.user.push('uses pnpm');

    expect(await blocks.render({ sessionId: 's1', userId: 'u1', historyHead: 'hello' })).toBe(
      first,
    );
    expect(await blocks.render({ sessionId: 's1', userId: 'u1', historyHead: 'hello' })).toBe(
      first,
    );
    expect(await blocks.render({ sessionId: 's2', userId: 'u1' })).toContain('uses pnpm');
    expect(
      await blocks.render({ sessionId: 's1', userId: 'u1', historyHead: '[Context summary]' }),
    ).toContain('uses pnpm');
  });
});
