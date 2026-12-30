// Parity round 30, item 313 — what the ACP SDK's v1 schema stopped naming in
// 2.16 stays on the wire: `session/rewind` with its capabilities and updates,
// and `usage` on the prompt response. Zeo 0.68.0 uses both, with the exact JSON
// asserted here.
//
// Raw JSON on the client side (acp-wire-harness.ts); the agent, its registered
// methods and the SDK's parsing are the real ones. Only `query()` is scripted.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assistant, lastCaptured, waitFor } from "./child-sessions-harness.js";
import { idle, result, running } from "./task-feed-harness.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import { transcriptUser, writeTranscript } from "./transcript-fixtures.js";
import { closeWires, rawClient, type Wire } from "./acp-wire-harness.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { capturingQuery } = await import("./child-sessions-harness.js");
  return { ...actual, query: vi.fn(capturingQuery) };
});

const SESSION = "5e1d0c2a-7b3f-4c9e-8a61-2f4d6b8c0e13";
const P1 = "11111111-0000-4000-8000-000000000001";
const A1 = "11111111-0000-4000-8000-000000000002";
const P2 = "11111111-0000-4000-8000-000000000003";
const A2 = "11111111-0000-4000-8000-000000000004";

let configDir: string;

beforeEach(async () => {
  configDir = await mkdtemp(path.join(os.tmpdir(), "acp-wire-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  clearTranscriptPathCache();
  const reply = (uuid: string, text: string) => ({
    type: "assistant",
    uuid,
    message: {
      id: `msg_${uuid}`,
      role: "assistant",
      model: "claude-test",
      content: [{ type: "text", text }],
    },
  });
  await writeTranscript(path.join(configDir, "projects", "-project"), SESSION, [
    transcriptUser(P1, "one"),
    reply(A1, "first"),
    transcriptUser(P2, "two"),
    reply(A2, "second"),
  ]);
});

afterEach(async () => {
  await closeWires();
  vi.unstubAllEnvs();
  await rm(configDir, { recursive: true, force: true });
});

async function connected(clientCapabilities: Wire) {
  const wire = rawClient();
  const initialized = await wire.request("initialize", { protocolVersion: 1, clientCapabilities });
  return { ...wire, initialized };
}

async function loaded(clientCapabilities: Wire) {
  const wire = await connected(clientCapabilities);
  const { error } = await wire.request("session/load", {
    sessionId: SESSION,
    cwd: configDir,
    mcpServers: [],
  });
  expect(error).toBeUndefined();
  return wire;
}

const REWIND = { session: { cursors: {}, rewind: {} } };
const cursors = (updates: Wire[]) => updates.filter((u) => u.sessionUpdate === "cursor_update");

describe("session/rewind on the wire", () => {
  it("is offered on the cursor before a prompt, and answers {} after session_rewound", async () => {
    const { request, updates, received } = await loaded(REWIND);
    expect(cursors(updates(SESSION))[0]).toEqual({
      sessionUpdate: "cursor_update",
      cursorId: `before:${P2}`,
      anchor: { type: "user_message", messageId: P2, position: "before" },
      capabilities: { fork: { _meta: { "_claude/restoreFiles": { version: 1 } } }, rewind: {} },
    });

    const response = await request("session/rewind", {
      sessionId: SESSION,
      cursorId: `before:${P2}`,
    });

    expect(response).toEqual({ jsonrpc: "2.0", id: response.id, result: {} });
    expect(received.at(-1)).toBe(response);
    expect(received.map((m) => m.params)).toContainEqual({
      sessionId: SESSION,
      update: { sessionUpdate: "session_rewound", cursorId: `before:${P2}` },
    });
    expect(lastCaptured().options.resumeSessionAt).toBe(A1);
  });

  it.each([
    ["no session.rewind", { session: { cursors: {} } }],
    ["no session.cursors", { session: { rewind: {} } }],
    ["a session.rewind that is not an object", { session: { cursors: {}, rewind: "yes" } }],
    ["a null session.rewind", { session: { cursors: {}, rewind: null } }],
    ["nothing", {}],
  ])("is not found for a client that declared %s", async (_what, capabilities) => {
    const { request, updates } = await loaded(capabilities);

    const { error } = await request("session/rewind", {
      sessionId: SESSION,
      cursorId: `before:${P2}`,
    });

    expect(error).toMatchObject({ code: -32601 });
    for (const { capabilities: offered } of cursors(updates())) {
      expect(offered).not.toHaveProperty("rewind");
    }
  });

  it.each([
    ["no params", undefined],
    ["no cursorId", { sessionId: SESSION }],
    ["a cursorId that is not a string", { sessionId: SESSION, cursorId: 2 }],
    ["an unknown cursor", { sessionId: SESSION, cursorId: "before:nope" }],
  ])("refuses %s with invalid params", async (_what, params) => {
    const { request } = await loaded(REWIND);

    expect((await request("session/rewind", params)).error).toMatchObject({ code: -32602 });
  });

  it("refuses a session it does not hold with -32002", async () => {
    const { request } = await connected(REWIND);
    const params = { sessionId: SESSION, cursorId: `before:${P2}` };

    expect((await request("session/rewind", params)).error).toMatchObject({ code: -32002 });
  });

  it("is refused, like every request, before initialize", async () => {
    const { request } = rawClient();
    const params = { sessionId: SESSION, cursorId: `before:${P2}` };

    expect((await request("session/rewind", params)).error).toMatchObject({ code: -32600 });
  });
});

/** One scripted turn whose only model call used these tokens. */
const TURN_USAGE = {
  input_tokens: 10,
  output_tokens: 20,
  cache_read_input_tokens: 300,
  cache_creation_input_tokens: 40,
};
const MODEL_USAGE = {
  "claude-test": {
    inputTokens: 10,
    outputTokens: 20,
    cacheReadInputTokens: 300,
    cacheCreationInputTokens: 40,
    webSearchRequests: 0,
    costUSD: 0,
    contextWindow: 200000,
    maxOutputTokens: 32000,
  },
};

async function promptOnce(clientCapabilities: Wire) {
  const wire = await loaded(clientCapabilities);
  const before = wire.received.length;
  const query = lastCaptured();
  const response = wire.request("session/prompt", {
    sessionId: SESSION,
    prompt: [{ type: "text", text: "go" }],
  });
  await waitFor(
    () => Boolean(wire.agent.sessions[SESSION]?.turnQueue?.length),
    "the prompt is queued",
  );
  const event = (value: Wire) => ({
    type: "stream_event",
    event: value,
    parent_tool_use_id: null,
    uuid: crypto.randomUUID(),
    session_id: SESSION,
  });
  const reply = assistant(SESSION, [{ type: "text", text: "done" }]);
  const { id } = reply.message;
  const start = { ...TURN_USAGE, output_tokens: 1 };
  for (const message of [
    running(SESSION),
    event({ type: "message_start", message: { id, model: "claude-test", usage: start } }),
    { ...reply, message: { ...reply.message, usage: start } },
    event({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: TURN_USAGE }),
    event({ type: "message_stop" }),
    { ...(result(SESSION) as Wire), usage: TURN_USAGE, modelUsage: MODEL_USAGE },
    idle(SESSION),
  ]) {
    query.script.out.push(message);
  }
  const answered = await response;
  return { response: answered, updates: wire.received.slice(before).map((m) => m.params?.update) };
}

describe("usage on the wire", () => {
  it("is on the prompt response, cached tokens apart from the input", async () => {
    const { response } = await promptOnce({});

    expect(response.result).toEqual({
      stopReason: "end_turn",
      usage: {
        inputTokens: 10,
        outputTokens: 20,
        cachedReadTokens: 300,
        cachedWriteTokens: 40,
        totalTokens: 370,
      },
    });
  });
});
