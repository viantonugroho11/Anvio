import type {
  CuratedMemoryPort,
  MemoryBlockEntries,
  MemoryBlockName,
  MemoryEdit,
  MemoryEditResult,
  MemoryProvider,
  StorageProvider,
} from '@anvio/core';
import { scanLearnedText } from '@anvio/core';

interface StoredBlocks extends MemoryBlockEntries {
  updatedAt: string;
}

/** How many stored facts to consider; far more than fit in the blocks. */
const FACT_WINDOW = 200;

/** Room is made before it is used, whatever order the edits come in. */
const ORDER: Record<MemoryEdit['action'], number> = { remove: 0, replace: 1, add: 2 };

/**
 * One small document per person, next to their stored facts (ADR-0041).
 *
 * The facts stay in the memory provider: they are the searchable record, sync to
 * Honcho or gbrain, and are never deleted here. A person without a document yet
 * starts from the newest facts that fit. Facts stored after the last edit are
 * included too, which is how setups without a model keep learning.
 */
export class CuratedMemory implements CuratedMemoryPort {
  /** Edits run one at a time, so two sessions of one person cannot drop each other's. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly memory: Pick<MemoryProvider, 'getByUser' | 'store'>,
    private readonly storage: Pick<StorageProvider, 'readJson' | 'writeJson'>,
    readonly limits: Readonly<Record<MemoryBlockName, number>>,
  ) {}

  async load(userId: string): Promise<MemoryBlockEntries> {
    const saved = await this.storage.readJson<StoredBlocks>(key(userId));
    const since = saved ? Date.parse(saved.updatedAt) : -Infinity;
    const newer = (await this.memory.getByUser(userId, 'fact', FACT_WINDOW)).filter(
      // `createdAt` is a string once it has been through a JSON file.
      (fact) => !saved || (fact.createdAt && new Date(fact.createdAt).getTime() > since),
    );
    const pick = (block: MemoryBlockName) =>
      newestThatFit(
        [
          ...(saved?.[block] ?? []),
          ...newer
            .filter((f) => (f.metadata?.block === 'memory' ? 'memory' : 'user') === block)
            .map((f) => f.content),
        ],
        this.limits[block],
      );
    return { user: pick('user'), memory: pick('memory') };
  }

  apply(
    from: { sessionId: string; userId: string },
    edits: MemoryEdit[],
  ): Promise<MemoryEditResult> {
    const run = this.queue.then(() => this.applyNow(from, edits));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async applyNow(
    from: { sessionId: string; userId: string },
    edits: MemoryEdit[],
  ): Promise<MemoryEditResult> {
    const blocks = await this.load(from.userId);
    const refused: MemoryEditResult['refused'] = [];
    const written: Array<{ block: MemoryBlockName; text: string }> = [];
    let changed = false;

    for (const edit of [...edits].sort((a, b) => ORDER[a.action] - ORDER[b.action])) {
      const reason = this.applyEdit(blocks, edit);
      if (reason) {
        refused.push({ edit, reason });
        continue;
      }
      changed = true;
      if (edit.action !== 'remove') written.push({ block: edit.block, text: oneLine(edit.text) });
    }

    if (changed) {
      // Facts first: if the document is not written, they still count as newer than it.
      for (const { block, text } of written) {
        await this.memory.store({ ...from, type: 'fact', content: text, metadata: { block } });
      }
      const saved: StoredBlocks = { ...blocks, updatedAt: new Date().toISOString() };
      await this.storage.writeJson(key(from.userId), saved);
    }
    return { stored: written.map((w) => w.text), refused };
  }

  /** Change `blocks` in place, or return why not. */
  private applyEdit(blocks: MemoryBlockEntries, edit: MemoryEdit): string | undefined {
    const entries = blocks[edit.block];
    const at = edit.action === 'add' ? entries.length : entries.indexOf(edit.target);
    if (at < 0) return 'no such entry';
    if (edit.action === 'remove') {
      entries.splice(at, 1);
      return undefined;
    }

    const text = oneLine(edit.text);
    if (!text) return 'empty text';
    const finding = scanLearnedText(edit.text);
    if (finding) return `looks unsafe to keep in the prompt (${finding})`;
    const others = [...blocks.user, ...blocks.memory].filter(
      (entry) => edit.action === 'add' || entry !== edit.target,
    );
    if (others.some((entry) => sameKey(entry) === sameKey(text))) return 'already stored';

    const next = [...entries];
    next.splice(at, 1, text);
    const limit = this.limits[edit.block];
    if (size(next) > limit) {
      return `over the limit of ${limit} characters for "${edit.block}"; remove or shorten entries first`;
    }
    entries.splice(at, 1, text);
    return undefined;
  }
}

/** User ids come from chat platforms, so they must not act as a path. */
function key(userId: string): string {
  return `memory/blocks/${encodeURIComponent(userId)}.json`;
}

/** One line per entry, so a stored one cannot open a section of its own. */
function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function sameKey(text: string): string {
  return oneLine(text).toLowerCase();
}

/** Characters as rendered: `- ` before each entry and a line break between them. */
function size(entries: string[]): number {
  return entries.reduce((sum, entry) => sum + entry.length + 2, Math.max(0, entries.length - 1));
}

/** Drops repeats and unsafe text, then the oldest entries that do not fit. */
function newestThatFit(entries: string[], limit: number): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of [...entries].reverse()) {
    const entry = oneLine(raw);
    if (!entry || seen.has(sameKey(entry)) || scanLearnedText(raw)) continue;
    seen.add(sameKey(entry));
    if (size([entry, ...kept]) <= limit) kept.unshift(entry);
  }
  return kept;
}
