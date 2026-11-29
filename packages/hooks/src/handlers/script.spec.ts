import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runScriptHandler } from './script.js';

describe('runScriptHandler env (T-047)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it.skipIf(process.platform === 'win32')('does not pass host secrets to the script', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-secret';
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-hook-'));
    const script = path.join(dir, 'h.sh');
    await fs.writeFile(script, '#!/bin/sh\necho "key=${ANTHROPIC_API_KEY:-none}"\n', {
      mode: 0o755,
    });
    const result = await runScriptHandler(dir, script, {}, 5000);
    expect(result.stdout.trim()).toBe('key=none');
    await fs.rm(dir, { recursive: true, force: true });
  });

  it.skipIf(process.platform === 'win32')(
    'a script that ignores stdin does not raise EPIPE',
    async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-hook-'));
      const script = path.join(dir, 'quick.sh');
      await fs.writeFile(script, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const big = { blob: 'x'.repeat(1_000_000) };
      for (let i = 0; i < 5; i++) {
        await expect(runScriptHandler(dir, script, big, 5000)).resolves.toBeDefined();
      }
      await fs.rm(dir, { recursive: true, force: true });
    },
  );
});
