import { describe, expect, it, vi } from "vitest";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  endEntryAfter,
  forkPointOf,
  LastReportedEntity,
  promptGetsCursor,
  withEntityTracking,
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
