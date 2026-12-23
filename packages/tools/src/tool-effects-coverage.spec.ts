import { describe, expect, it } from 'vitest';
import { isClassifiedBuiltin, toolEffects } from '@anvio/core';
import { TOOL_SCHEMAS } from './tool-schemas.js';

describe('tool effect classification (T-006)', () => {
  it('classifies every built-in tool', () => {
    const missing = Object.keys(TOOL_SCHEMAS).filter((name) => !isClassifiedBuiltin(name));
    // Add new tools to READ_ONLY_BUILTIN_TOOLS or BUILTIN_EFFECTS in @anvio/core.
    expect(missing).toEqual([]);
  });

  it('treats MCP and unknown tools as able to do anything', () => {
    for (const name of [
      'anvio_mcp__db__query',
      'anvio_tools__not_a_tool',
      'anvio_tools__toString',
    ]) {
      expect(toolEffects(name)).toContain('database');
    }
    expect(toolEffects('anvio_tools__file_read')).toEqual([]);
    expect(toolEffects('anvio_tools__file_write')).toEqual(['filesystem']);
  });
});
