import { describe, expect, it } from 'vitest';
import { compactionTrigger } from './context-compaction.js';
import { compactionConfigSchema } from './schemas/workspace.schema.js';

const config = (over = {}) => compactionConfigSchema.parse(over);

describe('compactionTrigger', () => {
  it('uses half of a large window and three quarters of a smaller one', () => {
    expect(compactionTrigger(1_000_000, config()).compactAt).toBe(500_000);
    expect(compactionTrigger(200_000, config()).compactAt).toBe(150_000);
  });

  it('applies the absolute cap and leaves room for the reply', () => {
    expect(compactionTrigger(1_000_000, config({ thresholdTokens: 120_000 })).compactAt).toBe(
      120_000,
    );
    expect(compactionTrigger(64_000, config(), 32_000).compactAt).toBe(32_000);
    expect(compactionTrigger(8_000, config(), 8_192).compactAt).toBe(4_000);
  });

  it('starts preparing shortly before the trigger', () => {
    expect(compactionTrigger(200_000, config()).prepareAt).toBe(132_000);
  });
});
