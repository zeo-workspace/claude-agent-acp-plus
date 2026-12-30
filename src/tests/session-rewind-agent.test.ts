/**
 * `session/rewind` on ACP v1 through the real `ClaudeAcpAgent` (upstream
 * #1848, #1853). The SDK's `query()` is the scripted one of
 * child-sessions-harness.ts; the stored conversation is a real transcript in
 * a temporary config dir, read by the real `getSessionMessages`. The
 * operation itself is covered in session-rewind.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { SessionNotification } from "@agentclientprotocol/sdk";
import { assistant, capturedQueries, lastCaptured, waitFor } from "./child-sessions-harness.js";
import { connect, disconnectAll } from "./child-sessions-connection.js";
import { idle, result } from "./task-feed-harness.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import { branchRecord, transcriptUser, writeTranscript } from "./transcript-fixtures.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { capturingQuery } = await import("./child-sessions-harness.js");
  return { ...actual, query: vi.fn(capturingQuery) };
});

const CURSORS = { session: { cursors: {} } };
const REWIND = { session: { cursors: {}, rewind: {} } };
const RESTORE_META = { "_claude/restoreFiles": { version: 1 } };

let configDir: string;
const projectDir = () => path.join(configDir, "projects", "-project");

beforeEach(async () => {
  configDir = await mkdtemp(path.join(os.tmpdir(), "session-rewind-agent-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  clearTranscriptPathCache();
});

afterEach(async () => {
  await disconnectAll();
  vi.unstubAllEnvs();
  await rm(configDir, { recursive: true, force: true });
});

type Update = Record<string, any>;
const update = (n: SessionNotification) => n.update as Update;
const kinds = (updates: SessionNotification[]) => updates.map((n) => update(n).sessionUpdate);
const cursorUpdates = (updates: SessionNotification[]) =>
  updates.map(update).filter((u) => u.sessionUpdate === "cursor_update");

/** A stored assistant record for the scripted reply `message`. */
const stored = (message: ReturnType<typeof assistant>) => ({
  type: "assistant",
  uuid: message.uuid,
  message: message.message,
});

/**
 * A live session that ran `turns` prompts, each answered by one assistant
 * message, with the transcript Claude Code would have written for them.
 */
async function liveSession(capabilities: Record<string, unknown>, turns = 2) {
  const c = await connect(capabilities);
  const s = await c.open();
  const session = (c.agent as any).sessions[s.sessionId];
  // The config dir THIS query runs with is where its transcript is.
  session.queryOptions.env = { ...session.queryOptions.env, CLAUDE_CONFIG_DIR: configDir };
  const sent: string[] = [];
  const track = (input: { push(message: any): void }) => {
    const push = input.push.bind(input);
    input.push = (message: any) => {
      sent.push(message.uuid);
      push(message);
    };
  };
  track(session.input);
  const records: Record<string, unknown>[] = [];
  const replies: ReturnType<typeof assistant>[] = [];
  /** One turn on the session's current query, stored as Claude Code stores it. */
  const turn = async (text: string) => {
    const query = lastCaptured();
    const response = c.agent.prompt({ sessionId: s.sessionId, prompt: [{ type: "text", text }] });
    await waitFor(() => sent.length > replies.length, "the prompt is pushed");
    const reply = assistant(s.sessionId, [{ type: "text", text: `reply to ${text}` }]);
    replies.push(reply);
    query.script.out.push(reply);
    endTurnOn(query, s.sessionId);
    return { response, reply, uuid: sent.at(-1)! };
  };
  for (let index = 0; index < turns; index++) {
    const { response, reply, uuid } = await turn(`prompt ${index + 1}`);
    expect((await response).stopReason).toBe("end_turn");
    records.push(transcriptUser(uuid, `prompt ${index + 1}`), stored(reply));
  }
  await writeTranscript(projectDir(), s.sessionId, records);
  const rewind = (cursorId: string) =>
    c.agent.rewindSession({ sessionId: s.sessionId, cursorId } as any);
  return { c, s, session, sent, replies, rewind, track };
}

/** Ends a turn on `query`: the harness's own `endTurn` pushes onto the query the session opened with. */
function endTurnOn(query: ReturnType<typeof lastCaptured>, sessionId: string) {
  query.script.out.push(result(sessionId));
  query.script.out.push(idle(sessionId));
}

const rewindPoint = async (sessionId: string) =>
  JSON.parse(await readFile(path.join(projectDir(), sessionId, "rewind.json"), "utf8"));

describe("the session.rewind capability gate", () => {
  it("gives a client with cursors only exactly the cursors it gets today, and no session/rewind", async () => {
    const { c, s, sent, replies, rewind } = await liveSession(CURSORS);
    expect(cursorUpdates(c.updates)).toEqual([
      {
        sessionUpdate: "cursor_update",
        cursorId: `after:${replies[0]!.uuid}`,
        capabilities: { fork: {} },
        anchor: { type: "agent_message", messageId: expect.any(String), position: "after" },
      },
      {
        sessionUpdate: "cursor_update",
        cursorId: `before:${sent[1]}`,
        capabilities: { fork: { _meta: RESTORE_META } },
        anchor: { type: "agent_message", messageId: expect.any(String), position: "after" },
      },
      {
        sessionUpdate: "cursor_update",
        cursorId: `after:${replies[1]!.uuid}`,
        capabilities: { fork: {} },
        anchor: { type: "agent_message", messageId: expect.any(String), position: "after" },
      },
    ]);

    const queries = capturedQueries.length;
    await expect(rewind(`before:${sent[1]}`)).rejects.toMatchObject({ code: -32601 });
    expect(capturedQueries).toHaveLength(queries);
    expect(lastCaptured().interrupts).toBe(0);
    expect(kinds(c.updates)).not.toContain("session_rewound");

    // A replay tells it the same.
    c.updates.length = 0;
    await c.agent.loadSession({ sessionId: s.sessionId, cwd: process.cwd(), mcpServers: [] });
    expect(cursorUpdates(c.updates).map((u) => u.capabilities)).toEqual([
      { fork: { _meta: RESTORE_META } },
      { fork: {} },
    ]);
  });

  it("refuses session/rewind for a client that declared session.rewind without session.cursors", async () => {
    const { c, sent, rewind } = await liveSession({ session: { rewind: {} } });
    expect(cursorUpdates(c.updates)).toEqual([]);
    await expect(rewind(`before:${sent[1]}`)).rejects.toMatchObject({ code: -32601 });
  });

  it("adds rewind to the cursor before a prompt, live and in a replay, and to no end cursor", async () => {
    const { c, s, sent, replies } = await liveSession(REWIND);
    const live = cursorUpdates(c.updates);
    expect(live.map((u) => [u.cursorId, u.capabilities])).toEqual([
      [`after:${replies[0]!.uuid}`, { fork: {} }],
      [`before:${sent[1]}`, { fork: { _meta: RESTORE_META }, rewind: {} }],
      [`after:${replies[1]!.uuid}`, { fork: {} }],
    ]);

    c.updates.length = 0;
    await c.agent.loadSession({ sessionId: s.sessionId, cwd: process.cwd(), mcpServers: [] });
    expect(cursorUpdates(c.updates)).toEqual([
      {
        sessionUpdate: "cursor_update",
        cursorId: `before:${sent[1]}`,
        capabilities: { fork: { _meta: RESTORE_META }, rewind: {} },
        anchor: { type: "user_message", messageId: sent[1], position: "before" },
      },
      expect.objectContaining({
        cursorId: `after:${replies[1]!.uuid}`,
        capabilities: { fork: {} },
      }),
    ]);
  });
});

describe("session/rewind on a live v1 session", () => {
  it("cuts the conversation in place: resumeSessionAt, rewind.json, session_rewound, then {}", async () => {
    const { c, s, session, sent, replies, rewind } = await liveSession(REWIND);
    const first = lastCaptured();
    c.updates.length = 0;

    const response = await rewind(`before:${sent[1]}`);

    expect(response).toEqual({});
    // The session keeps its id and its record; its query is a new one that
    // resumes the same conversation, stopped before the dropped prompt.
    expect((c.agent as any).sessions[s.sessionId]).toBe(session);
    const replacement = lastCaptured();
    expect(replacement).not.toBe(first);
    expect(replacement.options.resume).toBe(s.sessionId);
    expect(replacement.options.resumeSessionAt).toBe(replies[0]!.uuid);
    expect(replacement.options.sessionId).toBeUndefined();
    expect(replacement.options.forkSession).toBeUndefined();
    expect(first.script.closed).toBe(true);
    expect(first.interrupts).toBe(1);
    expect(await rewindPoint(s.sessionId)).toEqual({
      resumeSessionAt: replies[0]!.uuid,
      droppedPromptUuid: sent[1],
    });
    // Sent before the response, and nothing else that names an entity.
    expect(c.updates.map(update)).toContainEqual({
      sessionUpdate: "session_rewound",
      cursorId: `before:${sent[1]}`,
    });
    expect(session.rewindInFlight).toBe(false);
    expect(session.inPlaceRewind).toBeUndefined();
  });

  // Upstream #1907: as it exits, the old process names the dropped branch in
  // the transcript, and a second rewind would resume there.
  it("answers only once the process of the closed query has exited", async () => {
    const { c, session, sent, rewind } = await liveSession(REWIND);
    const { script } = lastCaptured();
    session.query.close = () => {
      script.closed = true;
    };
    c.updates.length = 0;

    let answered = false;
    const response = rewind(`before:${sent[1]}`).then(() => (answered = true));
    await waitFor(() => script.closed, "the old query is closed");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(answered).toBe(false);
    expect(kinds(c.updates)).not.toContain("session_rewound");

    script.out.end();
    await response;
    expect(kinds(c.updates)).toContain("session_rewound");
  });

  it("re-issues the cursor of the edited prompt where the dropped one lay, and rewinds a second time", async () => {
    const { c, s, session, sent, replies, rewind, track } = await liveSession(REWIND);
    const anchorOfDropped = cursorUpdates(c.updates).find(
      (u) => u.cursorId === `before:${sent[1]}`,
    )!.anchor;
    await rewind(`before:${sent[1]}`);
    track(session.input);
    c.updates.length = 0;

    // The edited prompt runs on the new query.
    const second = lastCaptured();
    const response = c.agent.prompt({
      sessionId: s.sessionId,
      prompt: [{ type: "text", text: "edited" }],
    });
    await waitFor(() => sent.length === 3, "the edited prompt is pushed");
    const reply = assistant(s.sessionId, [{ type: "text", text: "edited reply" }]);
    second.script.out.push(reply);
    endTurnOn(second, s.sessionId);
    expect((await response).stopReason).toBe("end_turn");

    const edited = cursorUpdates(c.updates);
    expect(edited[0]).toEqual({
      sessionUpdate: "cursor_update",
      cursorId: `before:${sent[2]}`,
      capabilities: { fork: { _meta: RESTORE_META }, rewind: {} },
      anchor: anchorOfDropped,
    });
    expect(edited[1]).toMatchObject({ cursorId: `after:${reply.uuid}` });

    // Claude Code stores the edited turn as a branch from the cut.
    const transcript = path.join(projectDir(), `${s.sessionId}.jsonl`);
    await appendFile(
      transcript,
      branchRecord(s.sessionId, replies[0]!.uuid, transcriptUser(sent[2]!, "edited")) +
        branchRecord(s.sessionId, sent[2]!, stored(reply)),
    );
    await expect(rewind(`before:${sent[1]}`)).rejects.toMatchObject({ code: -32602 });
    await expect(rewind(`before:${sent[2]}`)).resolves.toEqual({});
    expect(lastCaptured().options.resumeSessionAt).toBe(replies[0]!.uuid);
    expect(await rewindPoint(s.sessionId)).toEqual({
      resumeSessionAt: replies[0]!.uuid,
      droppedPromptUuid: sent[2],
    });
  });

  it("cancels a running turn as session/cancel does, then rewinds", async () => {
    const { c, s, session, sent, replies, rewind } = await liveSession(REWIND, 1);
    const first = lastCaptured();
    const order: string[] = [];
    // The turn to drop is in flight: Claude Code stored its prompt already.
    const running = c.agent
      .prompt({ sessionId: s.sessionId, prompt: [{ type: "text", text: "to drop" }] })
      .then((result) => {
        order.push(`prompt:${result.stopReason}`);
        return result;
      });
    await waitFor(() => sent.length === 2 && session.activeTurn != null, "the turn is active");
    await appendFile(
      path.join(projectDir(), `${s.sessionId}.jsonl`),
      branchRecord(s.sessionId, replies[0]!.uuid, transcriptUser(sent[1]!, "to drop")),
    );
    // An interrupt makes Claude Code end the turn and go idle.
    session.query.interrupt = async () => {
      first.interrupts += 1;
      endTurnOn(first, s.sessionId);
    };
    const original = c.updates.push.bind(c.updates);
    c.updates.push = (...items: SessionNotification[]) => {
      for (const n of items) {
        if (update(n).sessionUpdate === "session_rewound") order.push("session_rewound");
      }
      return original(...items);
    };

    await expect(rewind(`before:${sent[1]}`)).resolves.toEqual({});
    order.push("response");

    expect((await running).stopReason).toBe("cancelled");
    expect(order).toEqual(["prompt:cancelled", "session_rewound", "response"]);
    // The cancelled turn reported nothing, so its end cursor lies after the
    // entity the rewind leaves: the client would keep it, and it is cleared.
    const after = c.updates.map(update);
    const rewound = after.findIndex((u) => u.sessionUpdate === "session_rewound");
    expect(after.slice(rewound + 1)).toContainEqual({
      sessionUpdate: "cursor_update",
      cursorId: `after:${sent[1]}`,
      capabilities: null,
    });
    expect(first.interrupts).toBe(1);
    expect(first.script.closed).toBe(true);
    expect(lastCaptured().options.resumeSessionAt).toBe(replies[0]!.uuid);
  });

  it("holds a prompt sent while the rewind runs, and runs it on the rewound conversation", async () => {
    const { c, s, session, sent, rewind } = await liveSession(REWIND);
    const first = lastCaptured();
    const rewinding = rewind(`before:${sent[1]}`);
    // Sent in the same tick, right after the rewind.
    const response = c.agent.prompt({
      sessionId: s.sessionId,
      prompt: [{ type: "text", text: "edited" }],
    });
    await rewinding;
    const second = lastCaptured();
    expect(second).not.toBe(first);
    // Not on the query the rewind closed: the turn is queued on the new one.
    await waitFor(() => session.turnQueue?.length === 1, "the held prompt is queued");
    expect(sent).toHaveLength(2);
    second.script.out.push(assistant(s.sessionId, [{ type: "text", text: "edited reply" }]));
    endTurnOn(second, s.sessionId);
    expect((await response).stopReason).toBe("end_turn");
    expect(first.script.closed).toBe(true);
  });

  it("leaves the session on its query when the replacement does not start", async () => {
    const { c, s, session, sent, rewind } = await liveSession(REWIND);
    const first = lastCaptured();
    const { query } = await import("@anthropic-ai/claude-agent-sdk");
    const { capturingQuery } = await import("./child-sessions-harness.js");
    vi.mocked(query).mockImplementationOnce((args: any) => {
      const failing = capturingQuery(args) as any;
      failing.initializationResult = async () => {
        throw new Error("No message found with message.uuid of x");
      };
      return failing;
    });
    c.updates.length = 0;

    await expect(rewind(`before:${sent[1]}`)).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("could not resume at the cursor"),
    });

    expect(session.query).not.toBe(undefined);
    expect(first.script.closed).toBe(false);
    expect(lastCaptured().script.closed).toBe(true);
    expect(kinds(c.updates)).not.toContain("session_rewound");
    // No note in the thread: the request's error is the report.
    expect(kinds(c.updates)).not.toContain("agent_message_chunk");
    await expect(rewindPoint(s.sessionId)).rejects.toMatchObject({ code: "ENOENT" });
    expect(session.rewindInFlight).toBe(false);
  });

  it.each([
    ["an unknown cursor", () => "before:00000000-0000-4000-8000-000000000000", -32602],
    ["the end cursor", (_: string[], last: string) => `after:${last}`, -32602],
    ["the first prompt, which has no cursor", (sent: string[]) => `before:${sent[0]}`, -32602],
  ] as const)("fails with %s, after it cancelled the session's work", async (_, cursor, code) => {
    const { c, s, sent, replies, rewind } = await liveSession(REWIND);
    const first = lastCaptured();
    const queries = capturedQueries.length;
    await expect(rewind(cursor(sent, replies[1]!.uuid))).rejects.toMatchObject({ code });
    expect(first.interrupts).toBe(1);
    expect(capturedQueries).toHaveLength(queries);
    expect(first.script.closed).toBe(false);
    expect(kinds(c.updates)).not.toContain("session_rewound");
    await expect(rewindPoint(s.sessionId)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("fails with -32002 for a session the agent does not hold, and -32602 for bad params", async () => {
    const { c } = await liveSession(REWIND);
    await expect(
      c.agent.rewindSession({ sessionId: "no-such-session", cursorId: "before:x" } as any),
    ).rejects.toMatchObject({ code: -32002 });
    await expect(
      c.agent.rewindSession({ sessionId: "", cursorId: "before:x" } as any),
    ).rejects.toMatchObject({ code: -32602 });
    await expect(
      c.agent.rewindSession({ sessionId: "s", cursorId: "" } as any),
    ).rejects.toMatchObject({ code: -32602 });
  });
});

describe("a rewound session that is loaded again", () => {
  it("replays the cut history, with no cursor for a dropped turn", async () => {
    const { c, s, sent, replies, rewind } = await liveSession(REWIND, 3);
    await rewind(`before:${sent[1]}`);
    c.updates.length = 0;

    await c.agent.loadSession({ sessionId: s.sessionId, cwd: process.cwd(), mcpServers: [] });

    const replayed = c.updates.map(update);
    expect(
      replayed.filter((u) => u.sessionUpdate === "user_message_chunk").map((u) => u.messageId),
    ).toEqual([sent[0]]);
    expect(
      replayed.filter((u) => u.sessionUpdate === "agent_message_chunk").map((u) => u.content.text),
    ).toEqual(["reply to prompt 1"]);
    expect(cursorUpdates(c.updates).map((u) => u.cursorId)).toEqual([`after:${replies[0]!.uuid}`]);
  });

  it("resumes stopped at the cut in a new adapter process, and replays the same", async () => {
    const { s, sent, replies, rewind } = await liveSession(REWIND, 3);
    await rewind(`before:${sent[2]}`);

    // Another connection: the adapter was restarted and holds no session.
    const restarted = await connect(REWIND);
    await restarted.agent.loadSession({
      sessionId: s.sessionId,
      cwd: process.cwd(),
      mcpServers: [],
    });

    expect(lastCaptured().options.resume).toBe(s.sessionId);
    expect(lastCaptured().options.resumeSessionAt).toBe(replies[1]!.uuid);
    const replayed = restarted.updates.map(update);
    expect(
      replayed.filter((u) => u.sessionUpdate === "user_message_chunk").map((u) => u.messageId),
    ).toEqual([sent[0], sent[1]]);
    expect(
      cursorUpdates(restarted.updates).map((u) => [u.cursorId, !!u.capabilities.rewind]),
    ).toEqual([
      [`before:${sent[1]}`, true],
      [`after:${replies[1]!.uuid}`, false],
    ]);
    // The point stays until a prompt writes a branch from it.
    expect(await rewindPoint(s.sessionId)).toMatchObject({ droppedPromptUuid: sent[2] });
  });
});

describe("_claude/restoreFiles followed by session/rewind", () => {
  const restored = { canRewind: true, filesChanged: ["a.txt"], insertions: 1, deletions: 2 };

  it("restores on the query that holds the dropped prompt's checkpoint, then cuts", async () => {
    const { c, s, session, sent, rewind } = await liveSession(REWIND, 3);
    const calls: string[] = [];
    session.query.rewindFiles = vi.fn(async (uuid: string, options?: { dryRun?: boolean }) => {
      if (!options?.dryRun) calls.push(`old:${uuid}`);
      return restored;
    });

    const files = await c.agent.restoreFiles({
      sessionId: s.sessionId,
      cursorId: `before:${sent[2]}`,
    });
    expect(files).toEqual({
      status: "restored",
      filesChanged: ["a.txt"],
      insertions: 1,
      deletions: 2,
    });
    await expect(rewind(`before:${sent[2]}`)).resolves.toEqual({});

    // After the cut, a restore goes to the query that resumed at the cut: for
    // a cursor that survived it, whatever Claude Code restored on resume.
    session.query.rewindFiles = vi.fn(async (uuid: string, options?: { dryRun?: boolean }) => {
      if (!options?.dryRun) calls.push(`new:${uuid}`);
      return restored;
    });
    await c.agent.restoreFiles({ sessionId: s.sessionId, cursorId: `before:${sent[1]}` });
    expect(calls).toEqual([`old:${sent[2]}`, `new:${sent[1]}`]);
  });

  it("refuses to restore at a cursor that a rewind removed, or that never was", async () => {
    const { c, s, session, sent, rewind } = await liveSession(REWIND, 3);
    await expect(rewind(`before:${sent[1]}`)).resolves.toEqual({});
    session.query.rewindFiles = vi.fn(async () => restored);

    for (const cursorId of [`before:${sent[1]}`, `before:${sent[2]}`, "before:nope"]) {
      await expect(
        c.agent.restoreFiles({ sessionId: s.sessionId, cursorId }),
      ).rejects.toMatchObject({ code: -32602 });
    }
    expect(session.query.rewindFiles).not.toHaveBeenCalled();
    // The refusal gives the session back: the next rewind is not told to wait.
    expect(session.rewindInFlight).toBe(false);
  });

  it("refuses a rewind while a file restore runs, and a restore while a rewind runs", async () => {
    const { c, s, session, sent, rewind } = await liveSession(REWIND, 3);
    let finishRestore: ((result: typeof restored) => void) | undefined;
    session.query.rewindFiles = vi.fn(async (_uuid: string, options?: { dryRun?: boolean }) =>
      options?.dryRun
        ? restored
        : new Promise<typeof restored>((resolve) => (finishRestore = resolve)),
    );
    const restoring = c.agent.restoreFiles({
      sessionId: s.sessionId,
      cursorId: `before:${sent[2]}`,
    });
    await waitFor(() => finishRestore !== undefined, "the restore is in flight");

    await expect(rewind(`before:${sent[2]}`)).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("a file restore or another rewind is running"),
    });
    // Refused before the cancel: the restore's query is not interrupted.
    expect(lastCaptured().interrupts).toBe(0);
    finishRestore!(restored);
    expect((await restoring).status).toBe("restored");

    const rewinding = rewind(`before:${sent[2]}`);
    expect(
      await c.agent.restoreFiles({ sessionId: s.sessionId, cursorId: `before:${sent[1]}` }),
    ).toEqual({ status: "busy" });
    await rewinding;
  });
});
