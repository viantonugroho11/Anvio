import { describe, expect, it } from 'vitest';
import { LearningEngine } from '@anvio/learning';
import { DEFAULT_TOOL_GATEWAY_YAML, ToolGateway } from '@anvio/tools';
import { KnowledgeBaseStore, KnowledgeIngestEngine } from '@anvio/knowledge';
import { createMemoryProvider } from '@anvio/memory';
import { FilesystemStorageProvider } from '@anvio/storage';
import { Workspace } from '@anvio/workspace';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

describe('Phase H — Learning, Tools, Knowledge', () => {
  async function learningEngine(prefix: string) {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    await Workspace.init(tmp);
    const ws = await Workspace.open(tmp);
    const memory = createMemoryProvider('filesystem', ws.storage);
    return { tmp, engine: new LearningEngine(memory, tmp) };
  }

  it('memory nudge stores user preference facts', async () => {
    const { engine } = await learningEngine('anvio-h-');

    const result = await engine.onSessionCompleted({
      sessionId: 's1',
      userId: 'local-user',
      agentId: 'architect',
      messages: [
        { role: 'user', content: 'Remember that user prefers architecture diagrams in reviews' },
        { role: 'assistant', content: 'I will include diagrams in architecture reviews.' },
      ],
    });

    expect(result.memoryNudge.factsStored).toBeGreaterThan(0);
    // No auto-draft here: the loop fires once per agent run, so a
    // two-message exchange with no /capture marker must not produce a
    // skill (issue #64). Memory still learns from it.
    expect(result.skillDraft).toBeUndefined();
  });

  it('auto-drafts a skill when the session asks for it explicitly', async () => {
    const { engine } = await learningEngine('anvio-h-capture-');

    const result = await engine.onSessionCompleted({
      sessionId: 's2',
      userId: 'local-user',
      agentId: 'architect',
      messages: [
        { role: 'user', content: 'Remember that user prefers architecture diagrams in reviews' },
        { role: 'assistant', content: 'I will include diagrams in architecture reviews.' },
        { role: 'user', content: '/capture this as a skill for future architecture reviews' },
        { role: 'assistant', content: 'Captured the architecture review preference.' },
      ],
    });

    expect(result.skillDraft?.slug).toBeDefined();
  });

  it('tool gateway lists and runs web_fetch', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-h-tools-'));
    await Workspace.init(tmp);
    // A local page: a real one made a release fail when the network did.
    const config = DEFAULT_TOOL_GATEWAY_YAML.replace('allowHosts: []', "allowHosts: ['127.0.0.1']");
    await fs.mkdir(path.join(tmp, 'tools'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'tools/gateway.yaml'), config);
    const server = http.createServer((_req, res) => res.end('<p>hello</p>'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const gateway = await ToolGateway.load(tmp);
      expect(gateway.listTools()).toContain('anvio_tools__web_fetch');
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const result = await gateway.call({ name: 'anvio_tools__web_fetch', arguments: { url } });
      expect(result).toMatchObject({ status: 'completed', output: { url, content: ' hello ' } });
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('knowledge ingest synthesizes wiki from raw', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-h-kb-'));
    await Workspace.init(tmp);
    const store = new KnowledgeBaseStore(tmp);
    await store.appendRaw('playbook', 'note.md', '# Deployment\n\nAlways run tests first.');
    const ingest = new KnowledgeIngestEngine(store);
    const result = await ingest.ingest('playbook');
    expect(result.rawCount).toBe(1);
    expect(result.wikiFiles).toHaveLength(1);
    const wiki = await fs.readFile(
      path.join(store.wikiDir('playbook'), result.wikiFiles[0]!),
      'utf-8',
    );
    expect(wiki).toContain('Deployment');
  });

  it('honcho provider delegates to filesystem', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'anvio-honcho-'));
    const storage = new FilesystemStorageProvider(tmp);
    const provider = createMemoryProvider('honcho', storage);
    expect(provider.providerId).toBe('honcho');
    const health = await provider.healthCheck();
    expect(health.ok).toBe(true);
  });
});
