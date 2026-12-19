/**
 * `session/rewind` (ACP v1 unstable, the session rewind RFD; see
 * `docs/session-rewind.md`): remove a user message and everything after it
 * from the context of the SAME Claude session, the one the client holds, so an
 * edited message runs in the conversation the user is looking at. Ported from
 * upstream's session-rewind.ts (#1848, #1853), the `session/rewind` half; its
 * AIR extension `_session/rewind` is not ported.
 *
 * Not `_claude/rewind` (`rewind-by-fork.ts`), which answers the same intent
 * with a second session and can also restore files.
 *
 * The position is a session cursor (see `session-cursors.ts`): the one before
 * the user message to drop. The adapter replaces the session's query with one
 * that resumes the stored conversation at the entry before that message
 * (`resumeSessionAt`). Claude Code deletes nothing: the dropped entries stay
 * in the transcript as an orphan branch, and `rewind.json` records the cut
 * until the next prompt writes a branch that descends from it (see
 * `rewind-point.ts`).
 *
 * Files are not touched. A client that wants them back calls
 * `_claude/restoreFiles` on the same cursor BEFORE this method: the file
 * checkpoint of the dropped message belongs to the query this method closes.
 */
import { RequestError } from "@agentclientprotocol/sdk";
import { getSessionMessages, type SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { withPrecompactHistory } from "./compacted-history.js";
import { sessionConfigDir } from "./kyomei-usage.js";
import {
  clearRewindPoint,
  cutAtRewindPoint,
  prepareRewoundResume,
  readRewindPoint,
  type RewindPointLogger,
  writeRewindPoint,
} from "./rewind-point.js";
import { cursorMessageId, forkPointOf } from "./session-cursors.js";

export type SessionRewindRequest = {
  sessionId: string;
  /** A cursor that the session announced, before the user message to drop. */
  cursorId: string;
};

/** Why a rewind left the conversation as it was. */
export type SessionRewindRefusal =
  /** Claude is working, or a prompt is queued. */
  | "busy"
  /** The message is before the newest compaction of the conversation. */
  | "beforeCompaction"
  /** The query could not be replaced. The session goes on as it was. */
  | "providerRefused"
  /** The rewind point could not be written. Nothing changed. */
  | "persistFailed";

/** Why a rewind that a retry can make did not happen, for {@link rewindRefusedError}. */
const NOT_REWOUND: Record<Exclude<SessionRewindRefusal, "beforeCompaction">, string> = {
  busy: "Claude started working again. Try again.",
  providerRefused: "Claude Code could not resume at the cursor. Try again.",
  persistFailed: "the rewind point could not be written. Try again.",
};

/**
 * The error that `session/rewind` fails with when the rewind left the
 * conversation as it was: invalid params (-32602) for a cursor that no retry
 * can rewind to, an internal error (-32603) otherwise.
 */
export function rewindRefusedError(
  { sessionId, cursorId }: SessionRewindRequest,
  reason: SessionRewindRefusal,
): RequestError {
  if (reason === "beforeCompaction") {
    return RequestError.invalidParams(
      { cursorId },
      `Cursor ${cursorId} lies before the newest compaction of session ${sessionId}, where Claude Code cannot resume. Rewind to a later cursor, or fork the session at this one.`,
    );
  }
  return RequestError.internalError(
    { sessionId },
    `Session ${sessionId} was not rewound: ${NOT_REWOUND[reason]}`,
  );
}

/** The stored history of a session, as a replay shows it. */
export type RewindableHistory = {
  /** Every message of the conversation the session continues, from its first
   *  prompt on, across compactions. */
  visible: readonly SessionMessage[];
  /** The part of `visible` that the newest compaction left: where Claude Code
   *  can resume, and where a replay announces cursors. */
  current: readonly SessionMessage[];
};

/** What the rewind needs from the agent that holds the session. */
export type SessionRewindHost = {
  logger: RewindPointLogger;
  /** Whether a turn is active or queued. */
  claudeIsWorking(): boolean;
  loadHistory(): Promise<RewindableHistory>;
  /** Whether a replay shows the stored message as a user message (see `hasForkCursor`). */
  isShown(message: SessionMessage): boolean;
  /**
   * Replaces the session's query by one that resumes its conversation stopped
   * at `resumeSessionAt`, with the model, mode, effort, agent and Fast mode as
   * the user left them. Rejects with the old query still in place. On success
   * the old query has ended, and with it its background tasks and subagents.
   */
  replaceQuery(resumeSessionAt: string): Promise<void>;
  /**
   * The session is rewound to `cursorId`, and its conversation ends at
   * `resumeSessionAt`. Sends `session_rewound`, before the response.
   */
  rewound(cursorId: string, resumeSessionAt: string): void | Promise<void>;
};

/**
 * Drops the user message of `request.cursorId` and everything after it.
 *
 * Resolves when the cut is live and recorded in `rewind.json`. Rejects with
 * the error of {@link rewindRefusedError} when the conversation and the rewind
 * point are unchanged, and with -32602 for a cursor that the session's history
 * does not hold: the rewind never acts at another position.
 *
 * The point is written before the query is replaced, and restored to what it
 * was when the cut does not happen. A crash between the write and the cut
 * leaves a point that the next resume applies. When the restore fails too, the
 * request fails with an internal error that says so, since the next load of
 * the session applies a cut that was reported as not made.
 */
export async function rewindSessionInPlace(
  request: SessionRewindRequest,
  host: SessionRewindHost,
): Promise<void> {
  const { sessionId, cursorId } = request;
  const refuse = (reason: SessionRewindRefusal): RequestError => {
    host.logger.log(`[session/rewind] sessionId=${sessionId} outcome=refused reason=${reason}`);
    return rewindRefusedError(request, reason);
  };
  // The caller stopped the session's work before this call, so it is refused
  // only for work that started since.
  if (host.claudeIsWorking()) throw refuse("busy");
  const history = await host.loadHistory();
  const resumeSessionAt = forkPointOf(cursorId, history.visible, host.isShown);
  const droppedPromptUuid = cursorMessageId(cursorId);
  if (!resumeSessionAt || !droppedPromptUuid) {
    throw RequestError.invalidParams(
      { cursorId },
      `Cursor ${cursorId} is not a rewind position of session ${sessionId}`,
    );
  }
  // Claude Code resumes a compacted conversation from its newest compaction on
  // and finds no entry before it ("No message found with message.uuid of ...").
  if (!history.current.some((message) => message.uuid === resumeSessionAt)) {
    throw refuse("beforeCompaction");
  }
  // Before the query is replaced: marks the branch a second rewind resumes on.
  await prepareRewoundResume(sessionId, host.logger);
  // Read after the preparation, which removes a point that is no longer pending.
  const previousPoint = await readRewindPoint(sessionId, host.logger);

  try {
    await writeRewindPoint(sessionId, { resumeSessionAt, droppedPromptUuid });
  } catch (error) {
    host.logger.error(`Failed to record the rewind point of session ${sessionId}:`, error);
    throw refuse("persistFailed");
  }
  // Puts `rewind.json` back, for a cut that does not happen. A failure leaves
  // the new point in place, which the next resume of the session applies.
  const restorePoint = async () => {
    try {
      if (previousPoint) await writeRewindPoint(sessionId, previousPoint);
      else await clearRewindPoint(sessionId);
      return true;
    } catch (error) {
      host.logger.error(
        `Failed to restore the rewind point of session ${sessionId}; the next resume applies the cut:`,
        error,
      );
      return false;
    }
  };
  const pointNotRemoved = () =>
    RequestError.internalError(
      undefined,
      `The rewind of session ${sessionId} did not happen, but its rewind point could not be removed. The next load of the session applies the cut.`,
    );
  // A prompt can have been queued while the transcript was read and prepared
  // and the point written.
  if (host.claudeIsWorking()) {
    if (!(await restorePoint())) throw pointNotRemoved();
    throw refuse("busy");
  }

  try {
    await host.replaceQuery(resumeSessionAt);
  } catch (error) {
    host.logger.log(
      `[session/rewind] sessionId=${sessionId} outcome=failed reason=${error instanceof Error ? error.message : String(error)}; the conversation stays as it was`,
    );
    // The old query is still the session's, so there is nothing to recover.
    if (!(await restorePoint())) throw pointNotRemoved();
    throw refuse("providerRefused");
  }
  await host.rewound(cursorId, resumeSessionAt);
  host.logger.log(
    `[session/rewind] sessionId=${sessionId} outcome=rewound resumeSessionAt=${resumeSessionAt}`,
  );
}

/**
 * The history of `sessionId` that a cursor of it is resolved against: the
 * conversation the session continues, cut at its rewind point.
 */
export async function loadRewindableHistory(
  sessionId: string,
  logger?: RewindPointLogger,
): Promise<RewindableHistory> {
  const current = await cutAtRewindPoint(sessionId, await getSessionMessages(sessionId), logger);
  return {
    current,
    visible: await withPrecompactHistory(sessionId, current, sessionConfigDir(), logger),
  };
}
