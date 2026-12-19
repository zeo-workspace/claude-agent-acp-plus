/**
 * The in-place rewind behind `session/rewind` (session-rewind.ts), against a
 * fake host and a real transcript in a temporary config dir. Ported from
 * upstream's tests/session-rewind.test.ts (#1848); `_claude/rewind`, the
 * rewind into a new session, is in rewind-by-fork.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { isShownUserMessage } from "../acp-agent.js";
import { readRewindPoint, writeRewindPoint } from "../rewind-point.js";
import {
  loadRewindableHistory,
  rewindRefusedError,
  rewindSessionInPlace,
  type RewindableHistory,
  type SessionRewindHost,
} from "../session-rewind.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import {
  branchRecord,
  transcriptAssistant,
  transcriptUser,
  writeTranscript,
} from "./transcript-fixtures.js";

const SESSION_ID = "11111111-2222-3333-4444-555555555555";

function user(uuid: string, content: unknown, extra: Record<string, unknown> = {}) {
  return {
    type: "user",
    uuid,
    session_id: SESSION_ID,
    parent_tool_use_id: null,
    parent_agent_id: null,
    message: { role: "user", content },
    ...extra,
  } as unknown as SessionMessage;
}

function assistant(uuid: string) {
  return {
    type: "assistant",
    uuid,
    session_id: SESSION_ID,
    parent_tool_use_id: null,
    parent_agent_id: null,
    message: { role: "assistant", content: [{ type: "text", text: uuid }] },
  } as unknown as SessionMessage;
}

/** Three turns. A cursor exists before `u2` and `u3`, and `s1` is a subagent's prompt. */
const visible: SessionMessage[] = [
  user("u1", "first"),
  assistant("a1"),
  user("u2", "second"),
  assistant("a2"),
  user("r1", [{ type: "tool_result", tool_use_id: "t1", content: "ok" }]),
  assistant("a3"),
  user("s1", "subagent task", { parent_tool_use_id: "t2" }),
  user("u3", "third"),
  assistant("a4"),
];

function fakeHost(
  overrides: Partial<SessionRewindHost> = {},
  history: RewindableHistory = { visible, current: visible },
) {
  const replaceQuery = vi.fn<SessionRewindHost["replaceQuery"]>(async () => {});
  const rewound = vi.fn<SessionRewindHost["rewound"]>();
  const logger = { log: vi.fn(), error: vi.fn() };
  return {
    logger,
    claudeIsWorking: () => false,
    loadHistory: async () => history,
    isShown: isShownUserMessage,
    replaceQuery,
    rewound,
    ...overrides,
  } as SessionRewindHost & {
    replaceQuery: typeof replaceQuery;
    rewound: typeof rewound;
    logger: typeof logger;
  };
}

let configDir: string;

beforeEach(async () => {
  configDir = await mkdtemp(path.join(os.tmpdir(), "session-rewind-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  clearTranscriptPathCache();
  await writeTranscript(projectDir(), SESSION_ID, [
    transcriptUser("u1", "first"),
    transcriptAssistant("a1", "one"),
    transcriptUser("u2", "second"),
    transcriptAssistant("a2", "two"),
  ]);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(configDir, { recursive: true, force: true });
});

const projectDir = () => path.join(configDir, "projects", "project");
const rewindFile = () => path.join(projectDir(), SESSION_ID, "rewind.json");
const rewind = (host: SessionRewindHost, cursorId: string) =>
  rewindSessionInPlace({ sessionId: SESSION_ID, cursorId }, host);

describe("the position of an in-place rewind", () => {
  it.each([
    ["a cursor of no session", "before:nope"],
    ["an id that is no cursor", "u2"],
    ["the first message, which has no cursor", "before:u1"],
    ["a tool result", "before:r1"],
    ["a subagent's message", "before:s1"],
    ["an agent message", "before:a2"],
    ["the cursor at the end of the conversation", "after:a4"],
  ])("fails with -32602 for %s and changes nothing", async (_, cursorId) => {
    const host = fakeHost();
    await expect(rewind(host, cursorId)).rejects.toMatchObject({ code: -32602 });
    expect(host.replaceQuery).not.toHaveBeenCalled();
    expect(host.rewound).not.toHaveBeenCalled();
    expect(await readRewindPoint(SESSION_ID)).toBeUndefined();
  });

  it("resumes at the entry before the message, and reports the cursor", async () => {
    const host = fakeHost();
    await expect(rewind(host, "before:u3")).resolves.toBeUndefined();
    // The entry before `u3` is the subagent's prompt `s1`: the stored order.
    expect(host.replaceQuery).toHaveBeenCalledWith("s1");
    expect(host.rewound).toHaveBeenCalledWith("before:u3", "s1");
  });

  it("fails with -32602 for a message whose predecessor the newest compaction dropped", async () => {
    const host = fakeHost(
      {},
      { visible, current: visible.filter((message) => message.uuid !== "a1") },
    );
    await expect(rewind(host, "before:u2")).rejects.toMatchObject({
      code: -32602,
      message: expect.stringContaining("before the newest compaction"),
    });
    expect(host.replaceQuery).not.toHaveBeenCalled();
  });
});

describe("a rewind that Claude's work refuses", () => {
  it("fails with -32603 without touching anything while a turn runs", async () => {
    const host = fakeHost({ claudeIsWorking: () => true });
    await expect(rewind(host, "before:u2")).rejects.toMatchObject({ code: -32603 });
    expect(host.replaceQuery).not.toHaveBeenCalled();
    expect(await readRewindPoint(SESSION_ID)).toBeUndefined();
  });

  it.each([
    ["no point", undefined],
    ["an earlier pending point", { resumeSessionAt: "a1", droppedPromptUuid: "u2" }],
  ])("restores %s when a prompt is queued before the cut", async (_, previous) => {
    if (previous) await writeRewindPoint(SESSION_ID, previous);
    const before = previous && (await readFile(rewindFile(), "utf8"));
    let checks = 0;
    // The second check is the one after the point is written.
    const host = fakeHost({ claudeIsWorking: () => ++checks >= 2 });
    await expect(rewind(host, "before:u3")).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("Try again"),
    });
    expect(host.replaceQuery).not.toHaveBeenCalled();
    expect(host.rewound).not.toHaveBeenCalled();
    expect(await readRewindPoint(SESSION_ID)).toEqual(previous);
    if (before !== undefined) expect(await readFile(rewindFile(), "utf8")).toBe(before);
  });
});

describe("the rewind point of an in-place rewind", () => {
  it("is written before the query is replaced", async () => {
    const host = fakeHost();
    let writtenDuringCut: unknown;
    host.replaceQuery.mockImplementation(async () => {
      writtenDuringCut = await readRewindPoint(SESSION_ID);
    });
    await rewind(host, "before:u2");
    expect(writtenDuringCut).toEqual({ resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    expect(await readRewindPoint(SESSION_ID)).toEqual(writtenDuringCut);
    expect(host.rewound).toHaveBeenCalledTimes(1);
  });

  it("fails with -32603 and leaves the query alone when it cannot be written", async () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(configDir, "elsewhere"));
    clearTranscriptPathCache();
    const host = fakeHost();
    await expect(rewind(host, "before:u2")).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("could not be written"),
    });
    expect(host.replaceQuery).not.toHaveBeenCalled();
    expect(host.rewound).not.toHaveBeenCalled();
    expect(host.logger.error).toHaveBeenCalled();
  });

  it.each([
    ["no point", undefined],
    ["an earlier pending point", { resumeSessionAt: "a1", droppedPromptUuid: "u2" }],
  ])("restores %s when the query cannot be replaced", async (_, previous) => {
    if (previous) await writeRewindPoint(SESSION_ID, previous);
    const before = previous && (await readFile(rewindFile(), "utf8"));
    const host = fakeHost();
    host.replaceQuery.mockRejectedValueOnce(new Error("spawn failed"));
    await expect(rewind(host, "before:u3")).rejects.toMatchObject({
      code: -32603,
      message: expect.stringContaining("could not resume at the cursor"),
    });
    // The old query is still the session's: one attempt, and no recovery resume.
    expect(host.replaceQuery).toHaveBeenCalledTimes(1);
    expect(await readRewindPoint(SESSION_ID)).toEqual(previous);
    if (before !== undefined) expect(await readFile(rewindFile(), "utf8")).toBe(before);
    expect(host.rewound).not.toHaveBeenCalled();
  });

  describe("when it cannot be put back", () => {
    /** Replaces `rewind.json` with a directory, which `rm` without `recursive` cannot remove. */
    const blockRemoval = () => {
      rmSync(rewindFile(), { force: true });
      mkdirSync(rewindFile());
    };

    it("says so, when a prompt is queued before the cut", async () => {
      let checks = 0;
      const host = fakeHost({
        claudeIsWorking: () => {
          if (++checks < 2) return false;
          blockRemoval();
          return true;
        },
      });
      await expect(rewind(host, "before:u3")).rejects.toMatchObject({
        code: -32603,
        message: expect.stringContaining("The next load of the session applies the cut"),
      });
      expect(host.replaceQuery).not.toHaveBeenCalled();
    });

    it("says so, when the query cannot be replaced", async () => {
      const host = fakeHost();
      host.replaceQuery.mockImplementationOnce(async () => {
        blockRemoval();
        throw new Error("spawn failed");
      });
      await expect(rewind(host, "before:u3")).rejects.toMatchObject({
        code: -32603,
        message: expect.stringContaining("The next load of the session applies the cut"),
      });
      expect(host.rewound).not.toHaveBeenCalled();
    });
  });

  it("no longer accepts a cursor at or after the cut, and a second rewind works", async () => {
    const real = (overrides: Partial<SessionRewindHost> = {}) =>
      fakeHost({ loadHistory: () => loadRewindableHistory(SESSION_ID), ...overrides });
    await rewind(real(), "before:u2");

    // The transcript still holds the dropped branch, and the SDK reads it to its end.
    const afterRewind = await loadRewindableHistory(SESSION_ID);
    expect(afterRewind.visible.map((message) => message.uuid)).toEqual(["u1", "a1"]);
    await expect(rewind(real(), "before:u2")).rejects.toMatchObject({ code: -32602 });

    // The next prompts continue from the cut, as Claude Code writes them.
    const transcript = path.join(projectDir(), `${SESSION_ID}.jsonl`);
    for (const [parent, record] of [
      ["a1", transcriptUser("n1", "edited")],
      ["n1", transcriptAssistant("n2", "answer")],
      ["n2", transcriptUser("n3", "more")],
      ["n3", transcriptAssistant("n4", "more answer")],
    ] as const) {
      await appendFile(transcript, branchRecord(SESSION_ID, parent, record));
    }

    const second = real();
    expect(
      (await loadRewindableHistory(SESSION_ID)).visible.map((message) => message.uuid),
    ).toEqual(["u1", "a1", "n1", "n2", "n3", "n4"]);
    await rewind(second, "before:n3");
    expect(second.replaceQuery).toHaveBeenCalledWith("n2");
    expect(await readRewindPoint(SESSION_ID)).toEqual({
      resumeSessionAt: "n2",
      droppedPromptUuid: "n3",
    });
    // The second cut was prepared on the edited branch, not on the one the
    // first rewind dropped: its plain `last-prompt` line names that branch.
    const lastPrompt = (await readFile(transcript, "utf8"))
      .split("\n")
      .filter((line) => line.includes('"last-prompt"'))
      .map((line) => JSON.parse(line))
      .at(-1);
    expect(lastPrompt).toMatchObject({ leafUuid: "n4" });
  });

  it("leaves no stray file beside the point", async () => {
    await rewind(fakeHost(), "before:u2");
    expect(await readdir(path.dirname(rewindFile()))).toEqual(["rewind.json"]);
  });
});

describe("rewindRefusedError", () => {
  it.each([
    ["beforeCompaction", -32602],
    ["busy", -32603],
    ["providerRefused", -32603],
    ["persistFailed", -32603],
  ] as const)("fails a %s refusal with %i", (reason, code) => {
    const request = { sessionId: SESSION_ID, cursorId: "before:u2" };
    expect(rewindRefusedError(request, reason)).toMatchObject({ code });
  });
});
