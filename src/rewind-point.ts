/**
 * `rewind.json`: the record of the last in-place rewind of a session (see
 * `session-rewind.ts`), and what every read and every resume of the session
 * does with it. Ported from upstream's session-rewind.ts (#1704, #1848).
 *
 * Claude Code cuts a conversation only when it resumes it (`resumeSessionAt`),
 * and deletes nothing: the dropped entries stay in the transcript as an orphan
 * branch. Until the next prompt writes a branch that descends from the cut,
 * the newest leaf of the transcript still lies in the dropped branch, so
 *
 * - every read of the stored history cuts it at the point
 *   (`cutAtRewindPoint`: replays, forks, `_claude/rewind`), and
 * - every resume stops there (`prepareRewoundResume`).
 *
 * The point is removed by the first resume after the CLI stored a prompt on
 * the rewound branch; until then the file stays and cuts nothing, since the
 * stored history no longer holds the dropped prompt.
 */
import { RequestError } from "@agentclientprotocol/sdk";
import { getSessionMessages, type SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { randomBytes } from "node:crypto";
import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { sessionConfigDir } from "./kyomei-usage.js";
import { loadFullSessionHistory, recordParentUuid, recordPositions } from "./transcript-records.js";
import { findTranscript } from "./transcript-path.js";

export type RewindPointLogger = {
  log: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
};

/** A rewind: the entry the session resumes at, and the prompt it dropped. */
export type RewindPoint = {
  /** The last retained entry, for `resumeSessionAt`. */
  resumeSessionAt: string;
  /** The first entry of the dropped branch: the user prompt the rewind removed. */
  droppedPromptUuid: string;
};

/** `<projectDir>/<sessionId>/rewind.json`, beside the session's `subagents/`. */
async function rewindPointFile(sessionId: string): Promise<string | undefined> {
  const transcript = await findTranscript(sessionConfigDir(), sessionId);
  return transcript && path.join(path.dirname(transcript), sessionId, "rewind.json");
}

/** Records the last rewind of a session; replaced atomically. */
export async function writeRewindPoint(sessionId: string, point: RewindPoint): Promise<void> {
  const target = await rewindPointFile(sessionId);
  if (!target) throw new Error(`Session ${sessionId} has no transcript`);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.tmp.${randomBytes(8).toString("hex")}`;
  try {
    await writeFile(temporary, JSON.stringify(point), { mode: 0o600, flag: "wx" });
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/**
 * The last rewind of a session, or undefined for one that has none (no
 * `rewind.json`, ENOENT). A record that cannot be read (EACCES, EISDIR) or
 * parsed fails with an internal error: reading it as "no rewind" would show or
 * resume the dropped turns. The file stays, so the client can retry.
 */
export async function readRewindPoint(
  sessionId: string,
  logger?: RewindPointLogger,
): Promise<RewindPoint | undefined> {
  try {
    const file = await rewindPointFile(sessionId);
    if (!file) return undefined;
    let point: Partial<RewindPoint>;
    try {
      point = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") return undefined;
      throw error;
    }
    const { resumeSessionAt, droppedPromptUuid } = point ?? {};
    if (typeof resumeSessionAt !== "string" || typeof droppedPromptUuid !== "string") {
      throw new Error("rewind.json holds no resumeSessionAt and droppedPromptUuid");
    }
    return { resumeSessionAt, droppedPromptUuid };
  } catch (error) {
    logger?.error(`Failed to read the rewind point of session ${sessionId}:`, error);
    throw RequestError.internalError(
      undefined,
      `Session ${sessionId} was rewound, but its rewind point cannot be read (${error instanceof Error ? error.message : String(error)}). Repair rewind.json or its permissions, then retry.`,
    );
  }
}

/** Removes the record of the last rewind. */
export async function clearRewindPoint(sessionId: string): Promise<void> {
  const file = await rewindPointFile(sessionId);
  if (file) await rm(file, { force: true });
}

/**
 * The messages of the conversation that a session continues, given its stored
 * `history` and its `rewindPoint`. A rewind leaves the dropped branch in the
 * transcript, and until the next prompt writes a branch from the point,
 * `history` still ends in the dropped branch: it is cut before the dropped
 * prompt. Once a branch descends from the point, `history` no longer holds the
 * dropped prompt and is returned as it is.
 */
export function activeSessionMessages<M extends { uuid?: string | null }>(
  history: readonly M[],
  rewindPoint: RewindPoint | undefined,
): M[] {
  const at = rewindPoint
    ? history.findIndex((message) => message.uuid === rewindPoint.droppedPromptUuid)
    : -1;
  return at === -1 ? [...history] : history.slice(0, at);
}

/**
 * `stored`, the `getSessionMessages` chain of `sessionId`, without the branch
 * that a pending rewind dropped. Cut before reading across compactions: the
 * newest leaf is the last retained message.
 */
export async function cutAtRewindPoint<M extends { uuid?: string | null }>(
  sessionId: string,
  stored: readonly M[],
  logger?: RewindPointLogger,
): Promise<M[]> {
  return activeSessionMessages(stored, await readRewindPoint(sessionId, logger));
}

/**
 * The entry that a fork of the whole of `sessionId` ends at while a rewind is
 * pending, or undefined when there is none: the newest leaf then still lies in
 * the dropped branch.
 */
export async function pendingRewindEnd(
  sessionId: string,
  logger?: RewindPointLogger,
): Promise<string | undefined> {
  const point = await readRewindPoint(sessionId, logger);
  if (!point) return undefined;
  const stored = await getSessionMessages(sessionId);
  return stored.some((message) => message.uuid === point.droppedPromptUuid)
    ? point.resumeSessionAt
    : undefined;
}

/**
 * Prepares the transcript of `sessionId` for a resume, and returns the entry
 * that a pending rewind point makes the resume stop at, if any.
 *
 * Claude Code resumes the branch of the leaf that the last `last-prompt` line
 * of the transcript names, and looks up `resumeSessionAt` on that branch only.
 * A process that resumed at a rewind point keeps writing that line with the
 * leaf it loaded until it exits, and a query restart starts the next process
 * before the closed one has exited, so the line can name the branch that the
 * rewind dropped. A second rewind then fails with "No message found with
 * message.uuid of ...", and a plain resume brings the dropped turns back. So
 * the line is written for the leaf of the session's conversation: explicit at
 * a pending rewind point, whose dropped branch descends from it, and plain at
 * the newest entry otherwise. Once the point is no longer pending, the plain
 * line is all the next process needs, and `rewind.json` is removed.
 */
export async function prepareRewoundResume(
  sessionId: string,
  logger?: RewindPointLogger,
): Promise<string | undefined> {
  const point = await readRewindPoint(sessionId, logger);
  if (!point) return undefined;
  try {
    const history = await loadFullSessionHistory(sessionId);
    const byUuid = entriesByUuid(history);
    const newest = newestMainChainUuid(history);
    if (!newest) return undefined;
    const active = chainUuids(newest, history, byUuid);
    const pending = isPendingRewind(point, history, active);
    const leaf = pending ? point.resumeSessionAt : newest;
    await markResumedLeaf(sessionId, history, byUuid, leaf, pending);
    if (!pending) await clearRewindPoint(sessionId);
    return pending ? point.resumeSessionAt : undefined;
  } catch (error) {
    // A plain resume would bring the dropped turns back, so the resume fails
    // instead and the client can retry.
    logger?.error(`Failed to prepare the resume of rewound session ${sessionId}:`, error);
    throw RequestError.internalError(
      undefined,
      `Session ${sessionId} was rewound, but the cut could not be prepared (${error instanceof Error ? error.message : String(error)}). Try again.`,
    );
  }
}

/**
 * Whether the rewind is still to be applied: the dropped prompt is on the newest
 * conversation chain, or that chain does not pass through the point's resume
 * entry and holds nothing written after it (a branch from before the cut).
 * A chain through the resume entry without the dropped prompt is the edited
 * conversation, which a later entry of any other kind must not undo.
 */
function isPendingRewind(
  point: RewindPoint,
  history: SessionStoreEntry[],
  active: ReadonlySet<string>,
): boolean {
  const pointIndex = history.findIndex((entry) => entry.uuid === point.resumeSessionAt);
  if (pointIndex < 0) return false;
  if (active.has(point.droppedPromptUuid)) return true;
  if (active.has(point.resumeSessionAt)) return false;
  return !history.some((entry, index) => index > pointIndex && active.has(entry.uuid as string));
}

async function markResumedLeaf(
  sessionId: string,
  history: SessionStoreEntry[],
  byUuid: Map<string, SessionStoreEntry>,
  leaf: string,
  explicit: boolean,
): Promise<void> {
  const transcript = await findTranscript(sessionConfigDir(), sessionId);
  if (!transcript) return;
  const lines = (await readFile(transcript, "utf8")).split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!;
    if (!line.includes('"last-prompt"')) continue;
    try {
      const record = JSON.parse(line);
      if (record.type !== "last-prompt") continue;
      if (record.leafUuid === leaf && (record.explicit === true) === explicit) return;
      break;
    } catch {
      continue;
    }
  }
  const branch = chainUuids(leaf, history, byUuid);
  const lastPrompt = history
    .filter((entry) => branch.has(entry.uuid as string) && entry.type === "user")
    .map(storedPromptText)
    .findLast((text) => text !== undefined);
  const record = {
    type: "last-prompt",
    ...(lastPrompt !== undefined ? { lastPrompt } : {}),
    leafUuid: leaf,
    ...(explicit ? { explicit: true } : {}),
    sessionId,
  };
  const separator = lines.at(-1) === "" ? "" : "\n";
  await appendFile(transcript, `${separator}${JSON.stringify(record)}\n`);
}

/** The text of a user entry that carries a prompt, undefined for any other. */
function storedPromptText(entry: SessionStoreEntry): string | undefined {
  if (entry.isMeta === true || entry.isCompactSummary === true) return undefined;
  const content = (entry.message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  if (content.some((block) => (block as { type?: unknown } | null)?.type === "tool_result")) {
    return undefined;
  }
  const text = content
    .map((block) => block as { type?: unknown; text?: unknown } | null)
    .flatMap((block) =>
      block?.type === "text" && typeof block.text === "string" ? [block.text] : [],
    )
    .join("");
  return text.length > 0 ? text : undefined;
}

/** An entry of the main conversation: not a subagent's, and not the transcript of a tool. */
function isMainChainEntry(entry: SessionStoreEntry): boolean {
  return (
    entry.isSidechain !== true && entry.parent_tool_use_id == null && entry.parent_agent_id == null
  );
}

/** The entry types that the SDK reads as the conversation's chain; other records
 *  (titles, tags, summaries) are metadata even when they carry a `uuid`. */
const CHAIN_ENTRY_TYPES: ReadonlySet<unknown> = new Set([
  "user",
  "assistant",
  "system",
  "attachment",
]);

/** The uuid of the newest entry of the main conversation: the leaf that
 *  `getSessionMessages` reads. Like it, skips `progress` entries. */
function newestMainChainUuid(entries: SessionStoreEntry[]): string | undefined {
  return entries.findLast(
    (entry) =>
      typeof entry.uuid === "string" &&
      CHAIN_ENTRY_TYPES.has(entry.type) &&
      isMainChainEntry(entry),
  )?.uuid;
}

/** The uuids of `leaf` and of every entry of `history` it descends from. A
 *  compaction boundary has no `parentUuid`; the message before the compaction
 *  carries the chain on (see `recordParentUuid`). */
function chainUuids(
  leaf: string | undefined,
  history: SessionStoreEntry[],
  byUuid: ReadonlyMap<string, SessionStoreEntry>,
): Set<string> {
  const positions = recordPositions(history);
  const chain = new Set<string>();
  let cursor = leaf;
  while (cursor && !chain.has(cursor)) {
    const entry = byUuid.get(cursor);
    if (!entry) break;
    chain.add(cursor);
    cursor = recordParentUuid(entry, positions);
  }
  return chain;
}

function entriesByUuid(entries: SessionStoreEntry[]): Map<string, SessionStoreEntry> {
  return new Map(
    entries.flatMap((entry) => (typeof entry.uuid === "string" ? [[entry.uuid, entry]] : [])),
  );
}
