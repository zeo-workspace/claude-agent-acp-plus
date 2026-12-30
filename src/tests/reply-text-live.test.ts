// Parity round 30, item 312 — what of a reply reaches the client, and once
// (upstream #1885, #1905, #1962, #1900 and PR #1925).
//
// The real `ClaudeAcpAgent` over a scripted SDK stream; the assertions read
// the ACP wire only (child-sessions-harness.ts).

import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionNotification } from "@agentclientprotocol/sdk";
import {
  agentEnded,
  agentStarted,
  agentToolUse,
  assistant,
  kind,
  type Launch,
  tick,
  toolResult,
} from "./child-sessions-harness.js";
import {
  connect,
  disconnectAll,
  NESTED_CAPABILITIES,
  RFD_CAPABILITIES,
} from "./child-sessions-connection.js";
import { thinkingSignature } from "./helpers.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { capturingQuery } = await import("./child-sessions-harness.js");
  return { ...actual, query: vi.fn(capturingQuery) };
});

afterEach(async () => {
  vi.restoreAllMocks();
  await disconnectAll();
});

const AGENT: Launch = {
  toolUseId: "toolu_01ReaderLaunch",
  agentId: "a3f9c1d2e4b5a6c7",
  description: "Read the config",
};

/** The frames of one streamed message, in the order Claude Code sends them. */
function lane(sessionId: string, parent: string | null = null) {
  const event = (value: Record<string, unknown>) => ({
    type: "stream_event",
    event: value,
    parent_tool_use_id: parent,
    uuid: crypto.randomUUID(),
    session_id: sessionId,
  });
  const delta = (index: number, value: Record<string, unknown>) =>
    event({ type: "content_block_delta", index, delta: value });
  return {
    start: (id?: string) =>
      event({ type: "message_start", message: { id, model: "claude-test", usage: {} } }),
    openThinking: (index = 0) =>
      event({
        type: "content_block_start",
        index,
        content_block: { type: "thinking", thinking: "", signature: "" },
      }),
    think: (thinking: string, index = 0) => delta(index, { type: "thinking_delta", thinking }),
    sign: (signature: string, index = 0) => delta(index, { type: "signature_delta", signature }),
    say: (text: string, index = 0) => delta(index, { type: "text_delta", text }),
    whole: (id: string | undefined, content: unknown[]) => {
      const message = assistant(sessionId, content, parent);
      return { ...message, message: { ...message.message, id } };
    },
  };
}

const chunks = (
  updates: SessionNotification[],
  which: "agent_message_chunk" | "agent_thought_chunk",
  sessionId?: string,
) =>
  updates
    .filter((n) => kind(n) === which && (sessionId === undefined || n.sessionId === sessionId))
    .map((n) => (n.update as { content: { text: string } }).content.text);

async function turn(
  capabilities: Record<string, unknown>,
  frames: (sessionId: string) => Iterable<unknown> | AsyncIterable<unknown>,
) {
  const c = await connect(capabilities);
  const s = await c.open();
  const response = s.prompt();
  for await (const frame of frames(s.sessionId)) s.push(frame);
  s.endTurn();
  await response;
  return { updates: c.updates, sessionId: s.sessionId };
}

// A thinking block ends with a blank line; the reply goes out without it.
const PROSE = "I'll run the tests.\n\n";
const REPLY = "I'll run the tests.";
const PIECES = ["I'll run ", "the tests.\n\n"];

describe("a thinking block", () => {
  // Its consolidated message follows its signature and precedes its end.
  async function* thinkingFrames(
    sessionId: string,
    blockKind: "narration" | "thinking",
    pace: "in one burst" | "slowly",
    parent: string | null = null,
  ) {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const l = lane(sessionId, parent);
    const signature = thinkingSignature(blockKind);
    yield l.start("msg_1");
    yield l.openThinking();
    yield l.think("I'll ");
    // The consumer has read the frames so far when the clock moves.
    await tick();
    if (pace === "slowly") clock.mockReturnValue(1000);
    yield l.think("run ");
    yield l.think("the tests.\n\n");
    yield l.sign(signature);
    yield l.whole("msg_1", [{ type: "thinking", thinking: PROSE, signature }]);
    await tick();
    clock.mockRestore();
  }

  it.each([
    ["narration", "in one burst", [REPLY], []],
    ["thinking", "in one burst", [], [PROSE]],
    ["thinking", "slowly", [], PIECES],
    // Slower than any narration measured: the reply must still have it.
    ["narration", "slowly", [REPLY], PIECES],
  ] as const)("of the %s kind, streamed %s", async (blockKind, pace, messages, thoughts) => {
    const { updates } = await turn({}, (id) => thinkingFrames(id, blockKind, pace));

    expect(chunks(updates, "agent_message_chunk")).toEqual(messages);
    expect(chunks(updates, "agent_thought_chunk")).toEqual(thoughts);
  });

  it("that streamed no signature arrives once, as a thought", async () => {
    const { updates } = await turn({}, function* (id) {
      const l = lane(id);
      yield l.start("msg_1");
      yield l.openThinking();
      yield l.think("Hmm.");
      yield l.whole("msg_1", [{ type: "thinking", thinking: "Hmm." }]);
      yield l.say("Done.", 1);
      yield l.whole("msg_1", [{ type: "text", text: "Done." }]);
    });

    expect(chunks(updates, "agent_thought_chunk")).toEqual(["Hmm."]);
    expect(chunks(updates, "agent_message_chunk")).toEqual(["Done."]);
  });

  it("that never streamed goes out as the reply when it is narration", async () => {
    const { updates } = await turn({}, function* (id) {
      const signature = thinkingSignature("narration");
      yield lane(id).whole("msg_1", [{ type: "thinking", thinking: PROSE, signature }]);
    });

    expect(chunks(updates, "agent_message_chunk")).toEqual([REPLY]);
    expect(chunks(updates, "agent_thought_chunk")).toEqual([]);
  });

  it.each([
    ["streamed live", true],
    ["sent whole", false],
  ])("of a subagent, %s, is part of the child session's reply", async (_how, streamed) => {
    const { updates, sessionId } = await turn(RFD_CAPABILITIES, async function* (id) {
      const signature = thinkingSignature("narration");
      yield assistant(id, [agentToolUse(AGENT)]);
      yield agentStarted(id, AGENT);
      if (streamed) yield* thinkingFrames(id, "narration", "in one burst", AGENT.toolUseId);
      else
        yield lane(id, AGENT.toolUseId).whole("msg_1", [
          { type: "thinking", thinking: PROSE, signature },
        ]);
      yield agentEnded(id, AGENT);
      yield toolResult(id, AGENT.toolUseId, "done");
    });

    expect(chunks(updates, "agent_message_chunk", AGENT.agentId)).toEqual([REPLY]);
    expect(chunks(updates, "agent_thought_chunk")).toEqual([]);
    expect(chunks(updates, "agent_message_chunk", sessionId)).toEqual([]);
  });

  it("of a subagent stays out of the feed of a client without subagent text", async () => {
    const { updates } = await turn(NESTED_CAPABILITIES, function* (id) {
      const signature = thinkingSignature("narration");
      yield assistant(id, [agentToolUse(AGENT)]);
      yield agentStarted(id, AGENT);
      yield lane(id, AGENT.toolUseId).whole("msg_1", [
        { type: "thinking", thinking: PROSE, signature },
      ]);
      yield agentEnded(id, AGENT);
      yield toolResult(id, AGENT.toolUseId, "done");
    });

    expect(chunks(updates, "agent_message_chunk")).toEqual([]);
  });
});

describe("a reply that streamed", () => {
  it.each([
    ["nothing of a block that was rewritten after it streamed", "msg_1", ["Done."]],
    ["the whole answer requested again after a broken stream", "msg_2", ["Done.", "All done."]],
    ["the whole answer when the ids are missing", undefined, ["Done.", "All done."]],
  ])("sends %s", async (_what, id, expected) => {
    const { updates } = await turn({}, function* (sessionId) {
      const l = lane(sessionId);
      yield l.start(id === undefined ? undefined : "msg_1");
      yield l.say("Done.");
      yield l.whole(id, [{ type: "text", text: "All done." }]);
    });

    expect(chunks(updates, "agent_message_chunk")).toEqual(expected);
  });

  it("is sent once when it arrives as one message per block", async () => {
    const { updates } = await turn({}, function* (id) {
      const l = lane(id);
      yield l.start("msg_1");
      yield l.think("Let me think.");
      yield l.say("The answer.", 1);
      yield l.whole("msg_1", [{ type: "thinking", thinking: "Let me think." }]);
      yield l.whole("msg_1", [{ type: "text", text: "The answer." }]);
    });

    expect(chunks(updates, "agent_thought_chunk")).toEqual(["Let me think."]);
    expect(chunks(updates, "agent_message_chunk")).toEqual(["The answer."]);
  });

  it("is sent once while a subagent streams between its frames", async () => {
    const { updates, sessionId } = await turn(RFD_CAPABILITIES, function* (id) {
      const parent = lane(id);
      const child = lane(id, AGENT.toolUseId);
      yield assistant(id, [agentToolUse(AGENT)]);
      yield agentStarted(id, AGENT);
      yield parent.start("msg_parent");
      yield parent.say("Waiting");
      yield child.start("msg_child");
      yield child.say("Reading");
      yield parent.say(" for it.");
      yield child.say(" the file.");
      // Both rewritten by Claude Code, so only the id of its own stream tells
      // each of them was delivered.
      yield parent.whole("msg_parent", [{ type: "text", text: "[10:00] Waiting for it." }]);
      yield child.whole("msg_child", [{ type: "text", text: "[10:00] Reading the file." }]);
      yield agentEnded(id, AGENT);
      yield toolResult(id, AGENT.toolUseId, "done");
    });

    expect(chunks(updates, "agent_message_chunk", sessionId).join("|")).toBe("Waiting| for it.");
    expect(chunks(updates, "agent_message_chunk", AGENT.agentId).join("|")).toBe(
      "Reading| the file.",
    );
    const ids = updates
      .filter((n) => kind(n) === "agent_message_chunk")
      .map((n) => (n.update as { messageId?: string }).messageId);
    expect(ids).toEqual(["msg_parent", "msg_child", "msg_parent", "msg_child"]);
  });
});
