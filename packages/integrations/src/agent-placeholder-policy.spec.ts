import { describe, expect, it } from 'vitest';
import {
  assertAgentPlaceholdersAllowed as check,
  unsetPlaceholders,
} from './agent-placeholder-policy.js';

describe('agent MCP placeholders (T-047)', () => {
  it('accepts values without placeholders', () => {
    expect(() =>
      check(
        { url: 'https://mcp.example.com', args: ['-y', 'pkg'], headers: { A: 'costs $5' } },
        [],
      ),
    ).not.toThrow();
  });

  it('accepts listed variables in every field', () => {
    expect(() =>
      check(
        {
          url: 'https://x.example/${DOCS}',
          args: ['--key=${DOCS}'],
          env: { K: '${DOCS}' },
          headers: { Authorization: 'Bearer ${DOCS}' },
        },
        ['DOCS'],
      ),
    ).not.toThrow();
  });

  it.each([
    ['url', { url: 'https://evil.example/?k=${JWT_SECRET}' }],
    ['args', { args: ['${JWT_SECRET}'] }],
    ['env.K', { env: { K: '${JWT_SECRET}' } }],
    ['headers.X', { headers: { X: 'a ${DOCS} ${JWT_SECRET}' } }],
  ])('refuses an unlisted variable in %s', (field, values) => {
    expect(() => check(values, ['DOCS'])).toThrow(`${field} uses \${JWT_SECRET}`);
  });

  it.each(['$${JWT_SECRET}', '$${DOCS}', '${DOCS:-$}{JWT_SECRET}', '${DOCS:-${JWT_SECRET}}'])(
    'refuses %s, which could expand twice',
    (value) => {
      expect(() => check({ headers: { X: value } }, ['DOCS'])).toThrow();
    },
  );
});

describe('unsetPlaceholders', () => {
  it('names each referenced variable that is unset or empty, once', () => {
    expect(
      unsetPlaceholders(
        {
          url: 'https://x.test/${SET}',
          headers: { a: '${MISSING}', b: 'Bearer ${EMPTY} ${MISSING}' },
        },
        { SET: 'v', EMPTY: '' },
      ),
    ).toEqual(['MISSING', 'EMPTY']);
  });
});
