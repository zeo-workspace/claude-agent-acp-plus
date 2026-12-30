// Parity round 30, item 320 — a client with ACP notices is told that a turn
// waits for the API: once per wait, not once per attempt (upstream PR #1982).
import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { assistant } from "./child-sessions-harness.js";
import { connect, disconnectAll } from "./child-sessions-connection.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { capturingQuery } = await import("./child-sessions-harness.js");
  return { ...actual, query: vi.fn(capturingQuery) };
});

afterEach(async () => {
  vi.useRealTimers();
  await disconnectAll();
});

const NOTICES = { session: { notices: {} } };
const AIR = { _meta: { jetbrains: { air: { version: 1, capabilities: ["sessionFailure"] } } } };

const retry = (attempt: number, fields: object = {}) => ({
  type: "system",
  subtype: "api_retry",
  attempt,
  max_retries: 10,
  retry_delay_ms: 1_000,
  error_status: 529,
  error: "overloaded",
  uuid: randomUUID(),
  session_id: "s",
  ...fields,
});

/** Runs one turn that streams `messages`; the notices and the other updates. */
async function turn(
  capabilities: Record<string, unknown>,
  messages: (sessionId: string) => unknown[],
) {
  const c = await connect(capabilities);
  const s = await c.open();
  c.updates.length = 0;
  const response = s.prompt();
  s.push(...messages(s.sessionId));
  s.endTurn();
  expect((await response).stopReason).toBe("end_turn");
  const updates = c.updates.map(({ update }) => update as Record<string, any>);
  return {
    notices: updates.filter((u) => u.sessionUpdate === "notice"),
    air: updates.filter((u) => u._meta?.jetbrains?.air?.sessionFailure),
    text: updates.filter((u) => u.sessionUpdate === "agent_message_chunk"),
  };
}

const answer = (sessionId: string, parent: string | null = null) => ({
  ...assistant(sessionId, [{ type: "text", text: "partial" }]),
  parent_tool_use_id: parent,
});

describe("an API retry", () => {
  it("gives one notice per wait", async () => {
    const { notices, text } = await turn(NOTICES, () => [retry(1), retry(2), retry(3)]);

    expect(notices).toEqual([
      {
        sessionUpdate: "notice",
        severity: "warning",
        title: "Claude's API answered with an error (529). Trying again, up to 10 times.",
      },
    ]);
    expect(text).toEqual([]);
  });

  it("gives another one when Claude had answered in between", async () => {
    const { notices } = await turn(NOTICES, (id) => [retry(1), answer(id), retry(1), retry(2)]);
    expect(notices).toHaveLength(2);
  });

  it("stays one wait while a subagent answers", async () => {
    const { notices } = await turn(NOTICES, (id) => [retry(1), answer(id, "toolu_1"), retry(2)]);
    expect(notices).toHaveLength(1);
  });

  it("names a lost connection, and how long the next attempt waits", async () => {
    const { notices } = await turn(NOTICES, () => [
      retry(1, {
        error_status: null,
        error: "unknown",
        max_retries: 1,
        no_response: { waited_ms: 180_000, retry_wait_ms: 600_000 },
      }),
    ]);
    expect(notices).toMatchObject([
      {
        title: "The connection to Claude failed. Trying again, up to 1 time.",
        description: "No response after 180s; waiting up to 600s.",
      },
    ]);
  });

  it("says that the turn waits for the usage limit, even in a wait already told", async () => {
    const resets_at = Math.floor(Date.now() / 1000) + 2 * 3600 + 5 * 60 + 20;
    const limit = { error_status: 429, error: "rate_limit", usage_limit: { resets_at } };
    const { notices } = await turn(NOTICES, () => [retry(1), retry(2, limit), retry(3, limit)]);
    expect(notices.map(({ title }) => title)).toEqual([
      "Claude's API answered with an error (529). Trying again, up to 10 times.",
      "Your usage limit is reached. The turn goes on by itself when it resets, in about 2 h 5 min.",
    ]);
  });

  it.each([401, 403])("skips the first %i, which a new token settles", async (error_status) => {
    const auth = { error_status, error: "authentication_failed" };
    expect((await turn(NOTICES, () => [retry(1, auth)])).notices).toEqual([]);
    expect((await turn(NOTICES, () => [retry(1, auth), retry(2, auth)])).notices).toHaveLength(1);
  });

  it("stays a typed failure for a client that takes those, and nothing for the others", async () => {
    const both = await turn({ ...NOTICES, ...AIR }, () => [retry(1), retry(2)]);
    expect(both.notices).toEqual([]);
    expect(both.air.length).toBeGreaterThan(0);

    const none = await turn({}, () => [retry(1), retry(2)]);
    expect([none.notices, none.air, none.text]).toEqual([[], [], []]);
  });
});
