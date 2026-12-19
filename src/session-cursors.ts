/**
 * Session cursors (ACP v1 unstable, the session cursors RFD), ported from
 * upstream's session-cursors.ts (#1658, #1704, #1792, #1848): the positions of
 * a session that `session/fork` and `session/rewind` can act at.
 *
 * Two kinds, both with the `fork` capability, and only for a client that
 * declared `clientCapabilities.session.cursors` (the `SessionUpdate` union is
 * closed, so any other client would reject a `cursor_update`):
 *
 * - `before:<uuid>` -- the position before a stored user message. A fork at it
 *   copies the history before that message. The first entry of a history has
 *   no cursor: nothing is before it, and Claude Code forks at an entry.
 *   Plus adds `capabilities.fork._meta["_claude/restoreFiles"]`: the files can
 *   be put back to their state before that message (`_claude/restoreFiles`).
 *   A client that also declared `session.rewind` gets `capabilities.rewind`
 *   on it ({@link withRewindCapability}): `session/rewind` takes it and drops
 *   that message and everything after it (see `session-rewind.ts`).
 * - `after:<uuid>` -- the end of the conversation, after the newest stored
 *   entry, announced when a turn ends and at the end of a replay. A fork at it
 *   copies the history up to that entry, whatever the session stored since.
 *
 * A `cursorId` is derived from the uuid Claude Code stores, so it is the same
 * live, in every replay and after a restart; the adapter keeps no cursor table
 * of its own beyond the anchors below.
 */
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";

const BEFORE_MESSAGE = "before:";
const AFTER_ENTRY = "after:";

/** The `_meta` key, on a cursor's `capabilities.fork`, of plus's file restore. */
export const RESTORE_FILES_METHOD = "_claude/restoreFiles";
export const RESTORE_FILES_CAPABILITY_VERSION = 1;

/** The entity that a cursor is anchored to. */
export type CursorEntity =
  | { type: "user_message" | "agent_message" | "agent_thought"; messageId: string }
  | { type: "tool_call"; toolCallId: string }
  | { type: "compaction"; compactionId: string };

/** The side of its {@link CursorEntity} that a cursor lies on. */
export type CursorAnchor = CursorEntity & { position: "before" | "after" };

export type CursorUpdate = {
  sessionUpdate: "cursor_update";
  cursorId: string;
  capabilities: { fork: { _meta?: Record<string, unknown> }; rewind?: Record<string, never> };
  anchor: CursorAnchor;
};

/**
 * `update` with the `rewind` capability added: the cursor is also a position
 * that `session/rewind` accepts. Only for a client that declared
 * `session.rewind` (upstream #1848).
 */
export function withRewindCapability(update: CursorUpdate): CursorUpdate {
  return { ...update, capabilities: { ...update.capabilities, rewind: {} } };
}

/**
 * Clears a cursor the client would otherwise keep after a rewind: a
 * `cursor_update` whose `capabilities` is `null` (patch semantics of the
 * session cursors RFD), with no anchor, since an anchor never changes.
 */
export function clearedCursorUpdate(cursorId: string) {
  return { sessionUpdate: "cursor_update" as const, cursorId, capabilities: null };
}

/** The cursor before the user message `messageId`, placed by `anchor`. */
export function beforeMessageCursorUpdate(messageId: string, anchor: CursorAnchor): CursorUpdate {
  return {
    sessionUpdate: "cursor_update",
    cursorId: `${BEFORE_MESSAGE}${messageId}`,
    capabilities: {
      fork: {
        _meta: { [RESTORE_FILES_METHOD]: { version: RESTORE_FILES_CAPABILITY_VERSION } },
      },
    },
    anchor,
  };
}

/** The anchor of a cursor before a user message that the client holds by its uuid. */
export function beforeUserMessage(messageId: string): CursorAnchor {
  return { type: "user_message", messageId, position: "before" };
}

/** The cursor at the end of the conversation, after the stored entry `entryId`. */
export function endCursorUpdate(entryId: string, anchor: CursorAnchor): CursorUpdate {
  return {
    sessionUpdate: "cursor_update",
    cursorId: `${AFTER_ENTRY}${entryId}`,
    capabilities: { fork: {} },
    anchor,
  };
}

/** The uuid of the user message that `cursorId` lies before, or undefined. */
export function cursorMessageId(cursorId: string): string | undefined {
  return cursorId.startsWith(BEFORE_MESSAGE) && cursorId.length > BEFORE_MESSAGE.length
    ? cursorId.slice(BEFORE_MESSAGE.length)
    : undefined;
}

/** The uuid of the last entry of the session's own conversation in `messages`. */
export function lastEntryOf(messages: readonly SessionMessage[]): string | undefined {
  return messages.findLast((message) => message.uuid && message.parent_tool_use_id === null)?.uuid;
}

/**
 * The uuid of the newest stored entry of the session's own conversation after
 * the stream showed `message`; `current` is the one before it (upstream's
 * `endEntryAfter`). A compaction makes it unknown until the next assistant
 * message: the stream carries no uuid of what a compaction stores, and a fork
 * at the entry before it would drop the compaction the client holds. A
 * subagent's output and a replayed echo change nothing.
 */
export function endEntryAfter(
  message: {
    type: string;
    subtype?: string;
    uuid?: string;
    parent_tool_use_id?: string | null;
    isReplay?: boolean;
  },
  current: string | undefined,
): string | undefined {
  if (message.type === "system" && message.subtype === "compact_boundary") return undefined;
  if (message.parent_tool_use_id !== null || !message.uuid) return current;
  if (message.type === "assistant") return message.uuid;
  return message.type === "user" && !message.isReplay ? message.uuid : current;
}

/**
 * Whether a prompt gets a cursor when Claude Code takes it in. A slash command
 * does not: Claude Code stores it as command metadata or not at all, so no
 * replay shows a user message for it.
 */
export function promptGetsCursor(prompt: ReadonlyArray<{ type: string; text?: unknown }>): boolean {
  const first = prompt.find((block) => block.type === "text");
  return !(typeof first?.text === "string" && first.text.trimStart().startsWith("/"));
}

/**
 * Whether the entry `index` of `messages` has a cursor before it: a user
 * message that a replay shows (`isShown`), after an entry a fork can end with.
 */
export function hasForkCursor(
  messages: readonly SessionMessage[],
  index: number,
  isShown: (message: SessionMessage) => boolean,
): boolean {
  const message = messages[index];
  if (!message?.uuid || !messages[index - 1]?.uuid) return false;
  return isShown(message);
}

/**
 * The uuid of the entry that a fork at `cursorId` ends with, in the stored
 * history `messages`, or undefined for an id that is no cursor of it.
 */
export function forkPointOf(
  cursorId: string,
  messages: readonly SessionMessage[],
  isShown: (message: SessionMessage) => boolean,
): string | undefined {
  if (cursorId.startsWith(AFTER_ENTRY)) {
    const entryId = cursorId.slice(AFTER_ENTRY.length);
    return entryId && messages.some((message) => message.uuid === entryId) ? entryId : undefined;
  }
  const messageId = cursorMessageId(cursorId);
  if (messageId === undefined) return undefined;
  const index = messages.findIndex((message) => message.uuid === messageId);
  return hasForkCursor(messages, index, isShown) ? messages[index - 1]!.uuid : undefined;
}

/**
 * The last entity per session that the client holds and a cursor can anchor
 * to, fed with every `session/update` the agent sends. A subagent's output
 * (`_meta.claudeCode.parentToolUseId`) is not on the session's own timeline.
 * It also records, for each cursor that the agent announces, the entity that
 * the client held right before that position ({@link recordCursor}): a rewind
 * to the cursor leaves the client with exactly that entity, and the end cursor
 * of a turn that stored nothing is not announced twice with another anchor.
 */
export class LastReportedEntity {
  private readonly bySession = new Map<string, CursorEntity>();
  /** Per session, in announcement order: the entity before each announced cursor. */
  private readonly beforeCursor = new Map<string, Map<string, CursorEntity | undefined>>();

  sending(notification: {
    sessionId: string;
    update: { sessionUpdate: string; _meta?: unknown } & Record<string, unknown>;
  }): void {
    const { sessionId, update } = notification;
    const meta = update._meta as { claudeCode?: { parentToolUseId?: unknown } } | null | undefined;
    if (meta?.claudeCode?.parentToolUseId) return;
    const messageId = typeof update.messageId === "string" ? update.messageId : undefined;
    switch (update.sessionUpdate) {
      case "user_message_chunk":
        if (messageId) this.bySession.set(sessionId, { type: "user_message", messageId });
        break;
      case "agent_message_chunk":
        if (messageId) this.bySession.set(sessionId, { type: "agent_message", messageId });
        break;
      case "agent_thought_chunk":
        if (messageId) this.bySession.set(sessionId, { type: "agent_thought", messageId });
        break;
      case "tool_call":
        if (typeof update.toolCallId === "string") {
          this.bySession.set(sessionId, { type: "tool_call", toolCallId: update.toolCallId });
        }
        break;
      case "compaction_update":
        if (typeof update.compactionId === "string") {
          this.bySession.set(sessionId, { type: "compaction", compactionId: update.compactionId });
        }
        break;
      default:
    }
  }

  /** The position after the last entity of the session, if the client holds one. */
  after(sessionId: string): CursorAnchor | undefined {
    const entity = this.bySession.get(sessionId);
    return entity && { ...entity, position: "after" };
  }

  /** The last entity of the session that the client holds, if any. */
  last(sessionId: string): CursorEntity | undefined {
    return this.bySession.get(sessionId);
  }

  /** The agent announces `cursorId`; `before` is the entity the client holds right before it. */
  recordCursor(sessionId: string, cursorId: string, before: CursorEntity | undefined): void {
    let records = this.beforeCursor.get(sessionId);
    if (!records) this.beforeCursor.set(sessionId, (records = new Map()));
    records.set(cursorId, before);
  }

  /** Whether the agent announced `cursorId` since the client last rebuilt the session's entities. */
  announced(sessionId: string, cursorId: string): boolean {
    return this.beforeCursor.get(sessionId)?.has(cursorId) ?? false;
  }

  /**
   * The session is rewound to `cursorId`: the client drops the entities from
   * there on, so the entity recorded for the cursor is its last one (none for
   * a cursor that has no record: the next prompt then gets no cursor). The
   * records of the cursors at and after the cut go too.
   *
   * Returns the cursors announced after `cursorId` that the client keeps: each
   * lies after the same entity as `cursorId`, which the rewind leaves, such as
   * the cursor of a second prompt when the first one reported nothing, or the
   * end cursor of a turn that reported nothing. The session no longer serves
   * them.
   */
  rewind(sessionId: string, cursorId: string): string[] {
    const records = this.beforeCursor.get(sessionId);
    const before = records?.get(cursorId);
    if (before) this.bySession.set(sessionId, before);
    else this.bySession.delete(sessionId);
    if (!records?.has(cursorId)) return [];
    const kept: string[] = [];
    let cut = false;
    for (const [id, entity] of [...records]) {
      // `sending` stores a new object for each entity, so the same object means no entity between.
      if (cut && before !== undefined && entity === before) kept.push(id);
      cut ||= id === cursorId;
      if (cut) records.delete(id);
    }
    return kept;
  }

  /** The client no longer holds the session's entities: it closed, or a replay rebuilds them. */
  forget(sessionId: string): void {
    this.bySession.delete(sessionId);
    this.beforeCursor.delete(sessionId);
  }
}

/**
 * `client` with every `sessionUpdate` also fed to `entities`. A Proxy, so a
 * method looked up later on the client (a spy, a reassigned field) is the one
 * that runs.
 */
export function withEntityTracking<C extends object>(client: C, entities: LastReportedEntity): C {
  return new Proxy(client, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (property !== "sessionUpdate" || typeof value !== "function") {
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (notification: Parameters<LastReportedEntity["sending"]>[0]) => {
        entities.sending(notification);
        return value.call(target, notification);
      };
    },
  });
}
