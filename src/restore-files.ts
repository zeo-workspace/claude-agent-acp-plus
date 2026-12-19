/**
 * `_claude/restoreFiles` -- put a live session's files back to their state
 * before the user message a session cursor names, without touching the
 * conversation. The file half of `_claude/rewind`, addressed by a cursor from
 * `cursor_update` instead of a turn, so a client that forks at a cursor can
 * also restore the files there.
 *
 * It runs over the live query's `rewindFiles`, which takes a user-message
 * uuid: the same uuid a `before:<uuid>` cursor carries. Only such cursors
 * advertise it (`capabilities.fork._meta["_claude/restoreFiles"]`); an end
 * cursor names no user message and is refused.
 */
import { RequestError } from "@agentclientprotocol/sdk";
import type { RewindFilesResult } from "@anthropic-ai/claude-agent-sdk";
import { cursorMessageId, RESTORE_FILES_METHOD } from "./session-cursors.js";

export type RestoreFilesRequest = { sessionId: string; cursorId: string };

export type RestoreFilesResult =
  | {
      status: "restored";
      /** The files the restore set out to change, the ones it deletes included. */
      filesChanged: string[];
      insertions: number;
      deletions: number;
      /** Files left as they are because a link-safety check refused them. */
      skippedLinks?: number;
      /** Files left as they are because a backup failed (SDK 0.3.347). */
      skippedForFailedBackup?: number;
    }
  | { status: "busy" }
  | { status: "failed"; message: string };

/** Validate raw JSON-RPC params for `_claude/restoreFiles`. */
export function parseRestoreFilesRequest(params: unknown): RestoreFilesRequest {
  const record =
    params && typeof params === "object" ? (params as Record<string, unknown>) : undefined;
  const { sessionId, cursorId } = record ?? {};
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      `${RESTORE_FILES_METHOD} params require a non-empty sessionId`,
    );
  }
  if (typeof cursorId !== "string" || cursorId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      `${RESTORE_FILES_METHOD} params require a non-empty cursorId`,
    );
  }
  return { sessionId, cursorId };
}

/** The user-message uuid of a cursor that `_claude/restoreFiles` takes, or a -32602. */
export function restoreFilesTarget(cursorId: string): string {
  const uuid = cursorMessageId(cursorId);
  if (uuid === undefined) {
    throw RequestError.invalidParams(
      { cursorId },
      `${RESTORE_FILES_METHOD}: cursor ${JSON.stringify(cursorId)} does not advertise it`,
    );
  }
  return uuid;
}

/**
 * Restore at `uuid` through the live query; the caller has checked the session is idle.
 *
 * Claude Code names the files and counts the lines in the answer to a dry run only: a real
 * restore answers without them (measured with CLI 2.1.351). So the dry run is asked first, for
 * the report alone: if it fails, the restore still decides the outcome.
 */
export async function restoreFilesAt(
  rewindFiles: (uuid: string, options?: { dryRun?: boolean }) => Promise<RewindFilesResult>,
  uuid: string,
): Promise<RestoreFilesResult> {
  const preview = await rewindFiles(uuid, { dryRun: true }).catch(() => undefined);
  let result: RewindFilesResult;
  try {
    result = await rewindFiles(uuid);
  } catch (error) {
    return { status: "failed", message: error instanceof Error ? error.message : String(error) };
  }
  if (!result.canRewind) {
    return { status: "failed", message: result.error ?? "the files could not be restored" };
  }
  return {
    status: "restored",
    filesChanged: result.filesChanged ?? preview?.filesChanged ?? [],
    insertions: result.insertions ?? preview?.insertions ?? 0,
    deletions: result.deletions ?? preview?.deletions ?? 0,
    ...(result.skippedLinks ? { skippedLinks: result.skippedLinks } : {}),
    ...(result.skippedForFailedBackup
      ? { skippedForFailedBackup: result.skippedForFailedBackup }
      : {}),
  };
}
