import { describe, expect, it, vi } from "vitest";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  beforeMessageCursorUpdate,
  beforeUserMessage,
  clearedCursorUpdate,
  endEntryAfter,
  forkPointOf,
  LastReportedEntity,
  promptGetsCursor,
  withEntityTracking,
  withRewindCapability,
} from "../session-cursors.js";

const row = (type: string, uuid: string) =>
  ({ type, uuid, parent_tool_use_id: null, message: {} }) as unknown as SessionMessage;
const HISTORY = [
  row("user", "p1"),
  row("assistant", "a1"),
  row("user", "p2"),
  row("assistant", "a2"),
];
const shown = (message: SessionMessage) => message.type === "user";

describe("forkPointOf", () => {
  it("ends a fork before a user message at the entry before it", () => {
    expect(forkPointOf("before:p2", HISTORY, shown)).toBe("a1");
  });

  it("ends a fork at an end cursor's own entry", () => {
    expect(forkPointOf("after:a1", HISTORY, shown)).toBe("a1");
  });

  it.each(["before:p1", "before:a1", "after:gone", "before:", "after:", "p2"])(
    "finds no fork point for %j",
    (cursorId) => {
      expect(forkPointOf(cursorId, HISTORY, shown)).toBeUndefined();
    },
  );
});

describe("endEntryAfter", () => {
  it("follows assistant messages and live user messages of the session itself", () => {
    expect(endEntryAfter({ type: "assistant", uuid: "a", parent_tool_use_id: null }, "x")).toBe(
      "a",
    );
    expect(endEntryAfter({ type: "user", uuid: "u", parent_tool_use_id: null }, "x")).toBe("u");
  });

  it("ignores a replayed echo and a subagent's message", () => {
    expect(
      endEntryAfter({ type: "user", uuid: "u", parent_tool_use_id: null, isReplay: true }, "x"),
    ).toBe("x");
    expect(endEntryAfter({ type: "assistant", uuid: "a", parent_tool_use_id: "t" }, "x")).toBe("x");
  });

  it("forgets the end at a compaction", () => {
    expect(endEntryAfter({ type: "system", subtype: "compact_boundary" }, "x")).toBeUndefined();
  });
});

describe("promptGetsCursor", () => {
  it("gives a slash command no cursor", () => {
    expect(promptGetsCursor([{ type: "text", text: "  /compact" }])).toBe(false);
    expect(promptGetsCursor([{ type: "text", text: "fix it" }])).toBe(true);
  });
});

describe("withEntityTracking", () => {
  it("records the last entity of the session's own timeline, not a subagent's", async () => {
    const entities = new LastReportedEntity();
    const sessionUpdate = vi.fn(async (_notification: unknown) => {});
    const client = withEntityTracking({ sessionUpdate, other: () => 1 }, entities);

    await client.sessionUpdate({
      sessionId: "s",
      update: { sessionUpdate: "agent_message_chunk", messageId: "m1" },
    } as any);
    await client.sessionUpdate({
      sessionId: "s",
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "t1",
        _meta: { claudeCode: { parentToolUseId: "parent" } },
      },
    } as any);

    expect(sessionUpdate).toHaveBeenCalledTimes(2);
    expect(client.other()).toBe(1);
    expect(entities.after("s")).toEqual({
      type: "agent_message",
      messageId: "m1",
      position: "after",
    });
  });
});

describe("withRewindCapability", () => {
  it("adds rewind beside the capabilities the cursor has, and leaves the cursor it was given alone", () => {
    const cursor = beforeMessageCursorUpdate("p2", beforeUserMessage("p2"));
    expect(withRewindCapability(cursor)).toEqual({
      ...cursor,
      capabilities: { fork: { _meta: { "_claude/restoreFiles": { version: 1 } } }, rewind: {} },
    });
    expect(cursor.capabilities).not.toHaveProperty("rewind");
  });

  it("clears a cursor with null capabilities and no anchor", () => {
    expect(clearedCursorUpdate("after:u2")).toEqual({
      sessionUpdate: "cursor_update",
      cursorId: "after:u2",
      capabilities: null,
    });
  });
});

describe("LastReportedEntity.rewind", () => {
  const send = (entities: LastReportedEntity, sessionUpdate: string, id: string) =>
    entities.sending({
      sessionId: "s",
      update:
        sessionUpdate === "tool_call"
          ? { sessionUpdate, toolCallId: id }
          : { sessionUpdate, messageId: id },
    });
  /** Announces `cursorId` where the client is now. */
  const announce = (entities: LastReportedEntity, cursorId: string) =>
    entities.recordCursor("s", cursorId, entities.last("s"));

  it("leaves the client with the entity before the cursor, and forgets the cursors from it on", () => {
    const entities = new LastReportedEntity();
    send(entities, "agent_message_chunk", "m1");
    announce(entities, "after:a1");
    announce(entities, "before:u2");
    send(entities, "agent_message_chunk", "m2");
    announce(entities, "after:a2");

    expect(entities.rewind("s", "before:u2")).toEqual([]);

    expect(entities.after("s")).toEqual({
      type: "agent_message",
      messageId: "m1",
      position: "after",
    });
    expect(entities.announced("s", "after:a1")).toBe(true);
    expect(entities.announced("s", "before:u2")).toBe(false);
    expect(entities.announced("s", "after:a2")).toBe(false);
  });

  it("returns the later cursors that lie after the same entity: the client keeps them", () => {
    const entities = new LastReportedEntity();
    send(entities, "tool_call", "t1");
    announce(entities, "before:u2");
    // The turn of `u2` reported nothing: its end and the next prompt lie after `t1` too.
    announce(entities, "after:u2");
    announce(entities, "before:u3");
    send(entities, "agent_message_chunk", "m3");
    announce(entities, "after:a3");

    expect(entities.rewind("s", "before:u2")).toEqual(["after:u2", "before:u3"]);
    expect(entities.last("s")).toEqual({ type: "tool_call", toolCallId: "t1" });
  });

  it("leaves no anchor for a cursor it has no record of, such as after a resume without a replay", () => {
    const entities = new LastReportedEntity();
    send(entities, "agent_message_chunk", "m1");
    expect(entities.rewind("s", "before:u2")).toEqual([]);
    expect(entities.after("s")).toBeUndefined();
  });

  it("forgets the cursors with the entities when a replay rebuilds them", () => {
    const entities = new LastReportedEntity();
    send(entities, "agent_message_chunk", "m1");
    announce(entities, "after:a1");
    entities.forget("s");
    expect(entities.announced("s", "after:a1")).toBe(false);
    expect(entities.last("s")).toBeUndefined();
  });
});
