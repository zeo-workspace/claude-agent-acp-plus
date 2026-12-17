/**
 * ACP v1 session cursors as turns run (upstream #1658, #1792): the end cursor
 * when a turn ends, and the cursor before a prompt once Claude Code took it in.
 * The replay half, fork at a cursor and `_claude/restoreFiles` are in
 * session-cursors-agent.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionNotification } from "@agentclientprotocol/sdk/unstable";
import { ClaudeAcpAgent, type AcpClient } from "../acp-agent.js";
import { Pushable } from "../utils.js";
import {
  mockSessionState,
  successfulResultMessage,
  userEcho,
  wrapQuery,
} from "./session-doubles.js";

const SESSION_ID = "test-session";

vi.mock("../tools.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools.js")>();
  return { ...actual, registerHookCallback: vi.fn() };
});

function assistantMessage(uuid: string, apiId: string) {
  return {
    type: "assistant",
    uuid,
    session_id: SESSION_ID,
    parent_tool_use_id: null,
    parent_agent_id: null,
    message: {
      id: apiId,
      model: "claude-sonnet-4-6",
      role: "assistant",
      type: "message",
      stop_reason: null,
      content: [{ type: "text", text: `reply ${apiId}` }],
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    },
  };
}

describe("session cursors on a live session", () => {
  let updates: Array<Record<string, any>>;
  let agent: ClaudeAcpAgent;

  async function* twoTurns(input: Pushable<any>) {
    const iterator = input[Symbol.asyncIterator]();
    for (const [uuid, apiId] of [
      ["a1", "msg-1"],
      ["a2", "msg-2"],
    ]) {
      const { value: userMessage } = await iterator.next();
      yield userEcho(userMessage);
      yield assistantMessage(uuid, apiId);
      yield successfulResultMessage();
      yield { type: "system", subtype: "session_state_changed", state: "idle" };
    }
  }

  async function start(cursors: boolean) {
    updates = [];
    const client = {
      sessionUpdate: async (notification: SessionNotification) => {
        updates.push(notification.update as Record<string, any>);
      },
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
    } as unknown as AcpClient;
    agent = new ClaudeAcpAgent(client, { log: () => {}, error: () => {} });
    await agent.initialize({
      protocolVersion: 1,
      clientCapabilities: cursors ? { session: { cursors: {} } } : {},
    } as any);
    const input = new Pushable<any>();
    agent.sessions[SESSION_ID] = mockSessionState(
      { query: wrapQuery(twoTurns(input)), input },
      agent,
    );
    const sent: string[] = [];
    const originalPush = input.push.bind(input);
    input.push = (message: any) => {
      sent.push(message.uuid);
      originalPush(message);
    };
    return sent;
  }

  afterEach(() => {
    for (const session of Object.values(agent?.sessions ?? {})) {
      if (session?.accountUsageTimer) clearInterval(session.accountUsageTimer);
    }
  });

  beforeEach(() => vi.clearAllMocks());

  const cursorUpdates = () => updates.filter((u) => u.sessionUpdate === "cursor_update");

  it("announces the end cursor when a turn ends, and the cursor before the next prompt", async () => {
    const sent = await start(true);

    await agent.prompt({ sessionId: SESSION_ID, prompt: [{ type: "text", text: "one" }] });
    // The first prompt has nothing before it: only the end cursor.
    expect(cursorUpdates()).toEqual([
      {
        sessionUpdate: "cursor_update",
        cursorId: "after:a1",
        capabilities: { fork: {} },
        anchor: { type: "agent_message", messageId: "msg-1", position: "after" },
      },
    ]);

    await agent.prompt({ sessionId: SESSION_ID, prompt: [{ type: "text", text: "two" }] });
    await agent.sessions[SESSION_ID]?.consumer;

    expect(cursorUpdates().slice(1)).toEqual([
      {
        sessionUpdate: "cursor_update",
        cursorId: `before:${sent[1]}`,
        capabilities: { fork: { _meta: { "_claude/restoreFiles": { version: 1 } } } },
        anchor: { type: "agent_message", messageId: "msg-1", position: "after" },
      },
      {
        sessionUpdate: "cursor_update",
        cursorId: "after:a2",
        capabilities: { fork: {} },
        anchor: { type: "agent_message", messageId: "msg-2", position: "after" },
      },
    ]);
  });

  it("sends no cursor_update to a client that did not declare session.cursors", async () => {
    await start(false);

    await agent.prompt({ sessionId: SESSION_ID, prompt: [{ type: "text", text: "one" }] });
    await agent.prompt({ sessionId: SESSION_ID, prompt: [{ type: "text", text: "two" }] });

    expect(updates.length).toBeGreaterThan(0);
    expect(cursorUpdates()).toEqual([]);
  });
});
