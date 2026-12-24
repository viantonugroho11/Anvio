/** `user`: who the person is and what they prefer. `memory`: their environment and projects. */
export type MemoryBlockName = 'user' | 'memory';

/** Entries of each block, oldest first. */
export type MemoryBlockEntries = Record<MemoryBlockName, string[]>;

export type MemoryEdit =
  | { action: 'add'; block: MemoryBlockName; text: string }
  | { action: 'replace'; block: MemoryBlockName; target: string; text: string }
  | { action: 'remove'; block: MemoryBlockName; target: string };

export interface MemoryEditResult {
  /** Texts added or put in place of another. */
  stored: string[];
  refused: Array<{ edit: MemoryEdit; reason: string }>;
}

/** The bounded memory a person's agents see in their system prompt (ADR-0041). */
export interface CuratedMemoryPort {
  /** Characters per block; 0 means the block is off. */
  readonly limits: Readonly<Record<MemoryBlockName, number>>;
  load(userId: string): Promise<MemoryBlockEntries>;
  apply(
    from: { sessionId: string; userId: string },
    edits: MemoryEdit[],
  ): Promise<MemoryEditResult>;
}
