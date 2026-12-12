/**
 * `_claude/rewind` — take a session back to the end of an earlier turn, the
 * conversation and optionally the files (Zeo proposal §6.33, ask 61; zed
 * discussion #50192).
 *
 * The conversation is not truncated in place. A truncating resume
 * (`resumeSessionAt`) leaves the discarded entries in the same transcript, and
 * whether a later load follows the old tail until a new message is appended is
 * not something this adapter can prove offline. Instead the kept part is
 * copied into a NEW transcript with the SDK's documented `forkSession(id,
 * { upToMessageId })`, and the new session id goes back to the client, which
 * replaces the thread's session with it. The original transcript is left as
 * it was, so nothing is lost if the client fails to switch.
 *
 * Order matters: files first, through the live query's `rewindFiles` at the
 * first dropped prompt (its checkpoint is the files' state at the end of the
 * kept turn). If that fails nothing else is touched. A fork failure after a
 * file restore is reported with `filesRestored: true`, so the client can say
 * so. A forked transcript starts without file checkpoints (SDK docs), so a
 * later file rewind reaches only edits made after this one.
 */
import { RequestError } from "@agentclientprotocol/sdk";
import type { RewindFilesResult } from "@anthropic-ai/claude-agent-sdk";
import { type CutAt, parseCutAt, resolveTurnCut, type TranscriptRow } from "./turn-cut.js";

export const REWIND_METHOD = "_claude/rewind";
export const REWIND_CAPABILITY_KEY = "_claude/rewind";
export const REWIND_CAPABILITY_VERSION = 1;

export type RewindRequest = { sessionId: string; at: CutAt; restoreFiles: boolean };

export type RewindResult =
  | { status: "rewound"; sessionId: string; droppedTurns: number; filesRestored: boolean }
  | { status: "nothing_to_rewind" }
  | { status: "not_found" }
  | { status: "busy" }
  | { status: "failed"; stage: "files"; message: string }
  | { status: "failed"; stage: "conversation"; message: string; filesRestored: boolean };

/** What `rewindSession` needs from the adapter and the SDK. */
export type RewindDepsV2 = {
  readTranscript: () => Promise<TranscriptRow[]>;
  messageIdToUuid: ReadonlyMap<string, string>;
  /** The live query's `rewindFiles`, at a user-message uuid. */
  rewindFiles: (userMessageUuid: string) => Promise<RewindFilesResult>;
  /** Copy the transcript up to and including `upToUuid`; resolves the new id. */
  forkTranscript: (upToUuid: string) => Promise<string>;
};

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Validate raw JSON-RPC params for `_claude/rewind`. */
export function parseRewindRequest(params: unknown): RewindRequest {
  const record =
    params && typeof params === "object" ? (params as Record<string, unknown>) : undefined;
  const sessionId = record?.sessionId;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      `${REWIND_METHOD} params require a non-empty sessionId`,
    );
  }
  const restoreFiles = record?.restoreFiles ?? false;
  if (typeof restoreFiles !== "boolean") {
    throw RequestError.invalidParams(undefined, `${REWIND_METHOD} restoreFiles must be a boolean`);
  }
  return { sessionId, at: parseCutAt(record?.at, REWIND_METHOD), restoreFiles };
}

/** Rewind one session; the caller has already checked it is idle. */
export async function rewindSession(
  deps: RewindDepsV2,
  request: Pick<RewindRequest, "at" | "restoreFiles">,
): Promise<RewindResult> {
  const cut = resolveTurnCut(await deps.readTranscript(), request.at, deps.messageIdToUuid);
  if (cut.kind === "nothing_to_cut") return { status: "nothing_to_rewind" };
  if (cut.kind === "not_found") return { status: "not_found" };

  let filesRestored = false;
  if (request.restoreFiles) {
    try {
      const result = await deps.rewindFiles(cut.nextPromptUuid);
      if (!result.canRewind) {
        return {
          status: "failed",
          stage: "files",
          message: result.error ?? "the files could not be restored",
        };
      }
      filesRestored = true;
    } catch (error) {
      return { status: "failed", stage: "files", message: reason(error) };
    }
  }

  try {
    const sessionId = await deps.forkTranscript(cut.cutUuid);
    return { status: "rewound", sessionId, droppedTurns: cut.droppedTurns, filesRestored };
  } catch (error) {
    return { status: "failed", stage: "conversation", message: reason(error), filesRestored };
  }
}

/** The `_meta` key a `session/fork` request names its cut point under. */
export const FORK_AT_META_KEY = "_claude/forkAt";

/** How `unstable_forkSession` starts the forked query. */
export type ForkPlan = { resume: string; forkSession: boolean };

/** What `planFork` needs: the transcript reads and copies of a cut, plus a whole copy. */
export type ForkDeps = Pick<
  RewindDepsV2,
  "readTranscript" | "messageIdToUuid" | "forkTranscript"
> & {
  /** Copy the whole transcript to its newest leaf; resolves the new id. */
  forkWholeTranscript: () => Promise<string>;
};

/**
 * The SDK's `forkSession` throws `Session <id> not found` for a session with no
 * transcript, and `Invalid sessionId: <id>` for an id that is not a UUID (the
 * same two messages upstream's fork-session.ts maps to session-not-found).
 */
function isUnknownTranscript(error: unknown, sessionId: string): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.message === `Session ${sessionId} not found` ||
    error.message === `Invalid sessionId: ${sessionId}`
  );
}

/**
 * Fork from a turn (§6.33). Every fork is copied into its own transcript at
 * fork time, as upstream's fork-session.ts does (#1658), so a `session/load`
 * of the fork replays the copied turns at once. Without a cut point, or with
 * one at the last turn, the copy is the whole session; with an earlier cut it
 * ends at that turn. Either way the fork resumes the copy as it is.
 *
 * Resuming the parent with `forkSession` instead, as this did until 0.42.3,
 * writes nothing until the fork's first prompt: a load of the fork before that
 * replayed nothing (Zed showed an empty thread), and with another
 * `mcpServers` set it answered as a fresh session. That deferred plan is kept
 * only for a parent that has no transcript yet, where there is nothing to copy.
 */
export async function planFork(
  deps: ForkDeps,
  parentSessionId: string,
  at: CutAt | undefined,
): Promise<ForkPlan> {
  const wholeCopy = async (): Promise<ForkPlan> => {
    try {
      return { resume: await deps.forkWholeTranscript(), forkSession: false };
    } catch (error) {
      if (isUnknownTranscript(error, parentSessionId)) {
        return { resume: parentSessionId, forkSession: true };
      }
      throw error;
    }
  };
  if (at === undefined) return wholeCopy();
  const cut = resolveTurnCut(await deps.readTranscript(), at, deps.messageIdToUuid);
  if (cut.kind === "nothing_to_cut") return wholeCopy();
  if (cut.kind === "not_found") {
    throw RequestError.invalidParams(
      undefined,
      "the fork's cut point was not found in the session",
    );
  }
  return { resume: await deps.forkTranscript(cut.cutUuid), forkSession: false };
}
