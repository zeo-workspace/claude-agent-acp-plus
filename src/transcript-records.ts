/**
 * The raw records of a session's transcript, with their branches: what a
 * rewind needs to tell the conversation a session continues from the branch a
 * rewind dropped (see `rewind-point.ts`). Ported from upstream's
 * resumed-session.ts (#1704, #1760).
 *
 * `getSessionMessages` returns one chain only, the one of the newest leaf, and
 * drops what a branch left behind; these read every record of the file.
 */
import {
  importSessionToStore,
  type SessionStore,
  type SessionStoreEntry,
} from "@anthropic-ai/claude-agent-sdk";

/**
 * Every record of a session's transcript, including the inactive branches and
 * the history before a compaction that `getSessionMessages` leaves out. All
 * project directories of the config dir are searched.
 */
export async function loadFullSessionHistory(sessionId: string): Promise<SessionStoreEntry[]> {
  const entries: SessionStoreEntry[] = [];
  const store: SessionStore = {
    append: async (_key, batch) => {
      entries.push(...batch);
    },
    load: async () => null,
  };
  await importSessionToStore(sessionId, store, { includeSubagents: false });
  return entries;
}

/** The position of each record of a transcript, by its uuid. */
export function recordPositions(entries: readonly SessionStoreEntry[]): Map<unknown, number> {
  return new Map(
    entries.flatMap((entry, index) =>
      typeof entry.uuid === "string" ? [[entry.uuid, index]] : [],
    ),
  );
}

/**
 * The uuid of the record that `entry` follows, given the `positions` of the
 * records of its transcript: its `parentUuid`, or for a compaction boundary,
 * the message before the compaction.
 *
 * Claude Code can write a boundary whose `logicalParentUuid` is not in the
 * transcript: it lists the message in `compactMetadata.preservedMessages`, but
 * does not write it. Such a boundary follows
 * `compactMetadata.preservedSegment.tailUuid`, the `logicalParentUuid` of the
 * other boundaries, when that message comes before the boundary in the file.
 * In a fork, the boundary is the first record and the preserved messages come
 * after it: the boundary then keeps its `logicalParentUuid`.
 */
export function recordParentUuid(
  entry: SessionStoreEntry,
  positions: ReadonlyMap<unknown, number>,
): string | undefined {
  if (typeof entry.parentUuid === "string" && entry.parentUuid) return entry.parentUuid;
  const logical = entry.logicalParentUuid;
  if (typeof logical !== "string") return undefined;
  if (positions.has(logical) || entry.type !== "system" || entry.subtype !== "compact_boundary") {
    return logical;
  }
  const tail = preservedTailUuid(entry);
  const tailAt = tail === undefined ? undefined : positions.get(tail);
  const at = positions.get(entry.uuid);
  return tailAt !== undefined && at !== undefined && tailAt < at ? tail : logical;
}

function preservedTailUuid(entry: SessionStoreEntry): string | undefined {
  const segment = (entry.compactMetadata as { preservedSegment?: unknown } | undefined)
    ?.preservedSegment;
  const tail = (segment as { tailUuid?: unknown } | null | undefined)?.tailUuid;
  return typeof tail === "string" ? tail : undefined;
}
