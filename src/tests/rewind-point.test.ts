/**
 * `rewind.json` and what the reads and resumes of a session do with it
 * (rewind-point.ts). Ported from upstream's tests/session-rewind.test.ts
 * (#1704, #1848); the operation that writes the point is in
 * session-rewind.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getSessionMessages } from "@anthropic-ai/claude-agent-sdk";
import {
  activeSessionMessages,
  cutAtRewindPoint,
  pendingRewindEnd,
  prepareRewoundResume,
  readRewindPoint,
  writeRewindPoint,
} from "../rewind-point.js";
import { loadRewindableHistory } from "../session-rewind.js";
import { loadFullSessionHistory } from "../transcript-records.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import { clearPrecompactCache } from "../compacted-history.js";
import {
  branchRecord,
  transcriptAssistant,
  transcriptCompactBoundary,
  transcriptCompactSummary,
  transcriptUser,
  writeTranscript,
} from "./transcript-fixtures.js";

vi.mock("../transcript-records.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../transcript-records.js")>();
  return { ...original, loadFullSessionHistory: vi.fn(original.loadFullSessionHistory) };
});

const SESSION_ID = "11111111-2222-3333-4444-555555555555";

let configDir: string;

beforeEach(async () => {
  configDir = await mkdtemp(path.join(os.tmpdir(), "rewind-point-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  clearTranscriptPathCache();
  clearPrecompactCache();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(configDir, { recursive: true, force: true });
});

const projectDir = () => path.join(configDir, "projects", "project");
const transcript = () => path.join(projectDir(), `${SESSION_ID}.jsonl`);
const rewindFile = () => path.join(projectDir(), SESSION_ID, "rewind.json");
const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  );
const lastPrompts = async () =>
  (await readFile(transcript(), "utf8"))
    .split("\n")
    .filter((line) => line.includes('"last-prompt"'))
    .map((line) => JSON.parse(line));

describe("activeSessionMessages", () => {
  const history = [{ uuid: "u1" }, { uuid: "a1" }, { uuid: "u2" }, { uuid: "a2" }];

  it("cuts a history that still ends in the dropped branch", () => {
    expect(
      activeSessionMessages(history, { resumeSessionAt: "a1", droppedPromptUuid: "u2" }).map(
        (message) => message.uuid,
      ),
    ).toEqual(["u1", "a1"]);
  });

  it.each([
    ["no rewind point", undefined],
    [
      "a point whose dropped prompt a later branch left out",
      { resumeSessionAt: "a1", droppedPromptUuid: "gone" },
    ],
  ])("returns the history as it is for %s", (_, point) => {
    expect(activeSessionMessages(history, point)).toEqual(history);
  });
});

describe("the rewind point file", () => {
  beforeEach(() =>
    writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u1", "first"),
      transcriptAssistant("a1", "one"),
    ]),
  );

  it("is rewind.json beside the session's subagents directory, readable by its owner only", async () => {
    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    expect(JSON.parse(await readFile(rewindFile(), "utf8"))).toEqual({
      resumeSessionAt: "a1",
      droppedPromptUuid: "u2",
    });
    expect((await stat(rewindFile())).mode & 0o777).toBe(0o600);
  });

  it("cannot be written for a session without a transcript", async () => {
    await expect(
      writeRewindPoint("no-such-session", { resumeSessionAt: "a1", droppedPromptUuid: "u2" }),
    ).rejects.toThrow("has no transcript");
  });
});

describe("prepareRewoundResume", () => {
  beforeEach(async () => {
    await writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u1", "first"),
      transcriptAssistant("a1", "one"),
      transcriptUser("u2", "second"),
      transcriptAssistant("a2", "two"),
    ]);
  });

  it("does nothing for a session that was never rewound", async () => {
    expect(await prepareRewoundResume(SESSION_ID)).toBeUndefined();
    expect(await lastPrompts()).toEqual([]);
  });

  it("names the rewind point explicitly while the dropped branch is the newest", async () => {
    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    expect(await prepareRewoundResume(SESSION_ID)).toBe("a1");
    expect(await lastPrompts()).toEqual([
      {
        type: "last-prompt",
        lastPrompt: "first",
        leafUuid: "a1",
        explicit: true,
        sessionId: SESSION_ID,
      },
    ]);
    expect(await readRewindPoint(SESSION_ID)).toBeDefined();
  });

  it("writes the explicit line once: a second preparation finds it", async () => {
    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    await prepareRewoundResume(SESSION_ID);
    expect(await prepareRewoundResume(SESSION_ID)).toBe("a1");
    expect(await lastPrompts()).toHaveLength(1);
  });

  it("names the newest entry and removes the point once a branch descends from it", async () => {
    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    await appendFile(transcript(), branchRecord(SESSION_ID, "a1", transcriptUser("n1", "edited")));
    expect(await prepareRewoundResume(SESSION_ID)).toBeUndefined();
    expect(await lastPrompts()).toEqual([
      { type: "last-prompt", lastPrompt: "edited", leafUuid: "n1", sessionId: SESSION_ID },
    ]);
    expect(await readRewindPoint(SESSION_ID)).toBeUndefined();
  });
});

describe("a rewind into the messages that a compaction kept", () => {
  it("keeps the point when the boundary follows a message that is not in the transcript", async () => {
    // Claude Code lists "missing" in `allUuids`, but does not write it.
    await writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u0", "first"),
      transcriptAssistant("a0", "zero"),
      transcriptUser("p1", "kept prompt"),
      transcriptAssistant("p2", "kept answer"),
      transcriptUser("p3", "second kept prompt"),
      transcriptAssistant("p4", "second kept answer"),
      transcriptCompactBoundary("b1", "missing", {
        preservedSegment: { headUuid: "p1", anchorUuid: "s1", tailUuid: "p4" },
        preservedMessages: {
          anchorUuid: "s1",
          uuids: ["p1", "p2", "p3", "p4"],
          allUuids: ["p1", "p2", "p3", "p4", "missing"],
        },
      }),
      transcriptCompactSummary("s1"),
      transcriptUser("u2", "after"),
      transcriptAssistant("a2", "two"),
    ]);

    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "p2", droppedPromptUuid: "p3" });
    expect(await prepareRewoundResume(SESSION_ID)).toBe("p2");
    expect(await readRewindPoint(SESSION_ID)).toBeDefined();
  });
});

describe("prepareRewoundResume with trailing metadata and failures", () => {
  beforeEach(async () => {
    await writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u1", "first"),
      transcriptAssistant("a1", "one"),
      transcriptUser("u2", "second"),
      transcriptAssistant("a2", "two"),
    ]);
    await writeRewindPoint(SESSION_ID, { resumeSessionAt: "a1", droppedPromptUuid: "u2" });
    await appendFile(
      transcript(),
      [
        branchRecord(SESSION_ID, "a1", transcriptUser("n1", "edited")),
        branchRecord(SESSION_ID, "n1", transcriptAssistant("n2", "answer")),
        JSON.stringify({ type: "ai-title", uuid: "t1", aiTitle: "A title", sessionId: SESSION_ID }),
        "\n",
        JSON.stringify({ type: "tag", uuid: "t2", tag: "x", sessionId: SESSION_ID }),
        "\n",
      ].join(""),
    );
  });

  it("keeps the edited conversation when uuid-bearing metadata follows it", async () => {
    expect(await prepareRewoundResume(SESSION_ID)).toBeUndefined();
    expect(await readRewindPoint(SESSION_ID)).toBeUndefined();
    const lastPrompt = (await lastPrompts()).at(-1);
    expect(lastPrompt).toMatchObject({ leafUuid: "n2" });
    expect(lastPrompt.explicit).toBeUndefined();
  });

  it("fails the resume instead of resuming plainly when the history cannot be read", async () => {
    vi.mocked(loadFullSessionHistory).mockRejectedValueOnce(new Error("EIO"));
    await expect(prepareRewoundResume(SESSION_ID)).rejects.toMatchObject({
      message: expect.stringContaining("could not be prepared"),
    });
    expect(await readRewindPoint(SESSION_ID)).toBeDefined();
  });

  describe.each([
    [
      "cannot be read",
      async () => {
        await rm(rewindFile(), { force: true });
        await mkdir(rewindFile());
      },
    ],
    ["is not JSON", () => writeFile(rewindFile(), "{ not json")],
    ["lacks the cut", () => writeFile(rewindFile(), JSON.stringify({ resumeSessionAt: "a1" }))],
  ])("a rewind point that %s", (_, corrupt) => {
    beforeEach(corrupt);

    it("fails the resume, and leaves the transcript and the point alone", async () => {
      const before = await readFile(transcript(), "utf8");
      await expect(prepareRewoundResume(SESSION_ID)).rejects.toMatchObject({
        message: expect.stringContaining("Repair rewind.json or its permissions, then retry"),
      });
      expect(await readFile(transcript(), "utf8")).toBe(before);
      expect(await exists(rewindFile())).toBe(true);
    });

    it("fails the replay, the fork reads and the rewind instead of showing the dropped turns", async () => {
      const stored = await getSessionMessages(SESSION_ID);
      await expect(cutAtRewindPoint(SESSION_ID, stored)).rejects.toThrow("cannot be read");
      await expect(pendingRewindEnd(SESSION_ID)).rejects.toThrow("cannot be read");
      await expect(readRewindPoint(SESSION_ID)).rejects.toThrow("cannot be read");
      await expect(loadRewindableHistory(SESSION_ID)).rejects.toThrow("cannot be read");
    });
  });

  it("is unaffected by a failing history read when there is no rewind point", async () => {
    await rm(rewindFile(), { force: true });
    vi.mocked(loadFullSessionHistory).mockRejectedValueOnce(new Error("EIO"));
    expect(await prepareRewoundResume(SESSION_ID)).toBeUndefined();
    vi.mocked(loadFullSessionHistory).mockReset();
  });
});

describe("a pending rewind point", () => {
  const point = { resumeSessionAt: "a2", droppedPromptUuid: "u3" };

  beforeEach(async () => {
    await writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u1", "first"),
      transcriptAssistant("a1", "one"),
      transcriptUser("u2", "second"),
      transcriptAssistant("a2", "two"),
      transcriptUser("u3", "third"),
      transcriptAssistant("a3", "three"),
    ]);
  });

  it("is cut from the stored history, and from nothing else once it is not pending", async () => {
    const stored = await getSessionMessages(SESSION_ID);
    expect(stored.map((message) => message.uuid)).toEqual(["u1", "a1", "u2", "a2", "u3", "a3"]);
    expect(await cutAtRewindPoint(SESSION_ID, stored)).toHaveLength(6);

    await writeRewindPoint(SESSION_ID, point);
    expect((await cutAtRewindPoint(SESSION_ID, stored)).map((message) => message.uuid)).toEqual([
      "u1",
      "a1",
      "u2",
      "a2",
    ]);

    // The next prompt writes a branch from the point: the SDK reads that
    // branch, which no longer holds the dropped prompt, so nothing is cut.
    await appendFile(transcript(), branchRecord(SESSION_ID, "a2", transcriptUser("n1", "edited")));
    const edited = await getSessionMessages(SESSION_ID);
    expect((await cutAtRewindPoint(SESSION_ID, edited)).map((message) => message.uuid)).toEqual([
      "u1",
      "a1",
      "u2",
      "a2",
      "n1",
    ]);
  });

  it("is cut before the history of a compaction is read", async () => {
    await writeTranscript(projectDir(), SESSION_ID, [
      transcriptUser("u1", "first"),
      transcriptAssistant("a1", "one"),
      transcriptCompactBoundary("b1", "a1"),
      transcriptCompactSummary("s1"),
      transcriptUser("u2", "second"),
      transcriptAssistant("a2", "two"),
      transcriptUser("u3", "third"),
      transcriptAssistant("a3", "three"),
    ]);
    clearTranscriptPathCache();
    const uuids = async () =>
      (await loadRewindableHistory(SESSION_ID)).visible.map((message) => message.uuid);
    expect(await uuids()).toEqual(["u1", "a1", "s1", "u2", "a2", "u3", "a3"]);

    await writeRewindPoint(SESSION_ID, point);
    const history = await loadRewindableHistory(SESSION_ID);
    expect(history.visible.map((message) => message.uuid)).toEqual(["u1", "a1", "s1", "u2", "a2"]);
    expect(history.current.map((message) => message.uuid)).toEqual(["s1", "u2", "a2"]);
  });

  it("ends a fork of the whole session at its resume entry, until a branch descends from it", async () => {
    expect(await pendingRewindEnd(SESSION_ID)).toBeUndefined();
    await writeRewindPoint(SESSION_ID, point);
    expect(await pendingRewindEnd(SESSION_ID)).toBe("a2");

    await appendFile(transcript(), branchRecord(SESSION_ID, "a2", transcriptUser("n1", "edited")));
    expect(await pendingRewindEnd(SESSION_ID)).toBeUndefined();
  });
});
