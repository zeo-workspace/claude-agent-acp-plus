import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFile, mkdtemp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { clearTranscriptPathCache, findTranscript } from "../transcript-path.js";
import { clearPrecompactCache, withPrecompactHistory } from "../compacted-history.js";
import { debugSessionTiming, SESSION_LOG_LEVEL_ENV } from "../session-timing.js";

const SID = "cache-session";

/** Every timing line the lookups wrote, debug level switched on. */
function capturingLogger() {
  const lines: string[] = [];
  return { lines, log: (...args: unknown[]) => lines.push(args.join(" ")) };
}

const outcomes = (lines: string[]) =>
  lines.map((line) => /outcome=(\S+)/.exec(line)?.[1]).filter(Boolean);

let configDir: string;

beforeEach(async () => {
  configDir = await mkdtemp(path.join(os.tmpdir(), "session-path-cache-"));
  clearTranscriptPathCache();
  clearPrecompactCache();
  vi.stubEnv(SESSION_LOG_LEVEL_ENV, "debug");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(configDir, { recursive: true, force: true });
});

async function writeTranscript(project: string, body = "{}\n"): Promise<string> {
  const dir = path.join(configDir, "projects", project);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${SID}.jsonl`);
  await writeFile(file, body);
  return file;
}

describe("findTranscript cache", () => {
  // Upstream #1876 and its follow-up PR #1971: an id that is not a plain file name.
  it.each(["", ".", "..", "../../outside", "..\\..\\outside", "C:outside", "/etc/x", "a\0b"])(
    "looks nowhere for the id %j",
    async (sessionId) => {
      const logger = capturingLogger();
      await mkdir(path.join(configDir, "projects", "-project"), { recursive: true });
      await writeFile(path.join(configDir, "outside.jsonl"), "{}\n");

      expect(await findTranscript(configDir, sessionId, logger)).toBeUndefined();
      expect(logger.lines.join("\n")).not.toContain("projects=");
    },
  );

  it("scans on the first lookup and answers the second from the cache", async () => {
    const file = await writeTranscript("-b-project");
    await mkdir(path.join(configDir, "projects", "-a-project"), { recursive: true });
    const logger = capturingLogger();

    expect(await findTranscript(configDir, SID, logger)).toBe(file);
    expect(await findTranscript(configDir, SID, logger)).toBe(file);

    expect(outcomes(logger.lines)).toEqual(["found", "hit"]);
    expect(logger.lines[0]).toContain("projects=2");
  });

  it("never caches an absence: a transcript written later is found", async () => {
    await mkdir(path.join(configDir, "projects", "-a-project"), { recursive: true });
    const logger = capturingLogger();

    expect(await findTranscript(configDir, SID, logger)).toBeUndefined();
    const file = await writeTranscript("-a-project");
    expect(await findTranscript(configDir, SID, logger)).toBe(file);

    expect(outcomes(logger.lines)).toEqual(["absent", "found"]);
  });

  it("drops a stale entry and rescans when the transcript moved", async () => {
    const before = await writeTranscript("-old-project");
    const logger = capturingLogger();
    expect(await findTranscript(configDir, SID, logger)).toBe(before);

    const afterDir = path.join(configDir, "projects", "-new-project");
    await mkdir(afterDir, { recursive: true });
    const after = path.join(afterDir, `${SID}.jsonl`);
    await rename(before, after);

    expect(await findTranscript(configDir, SID, logger)).toBe(after);
    expect(logger.lines[1]).toContain("outcome=found stale=true");
  });

  it("drops a stale entry and proves the absence when the transcript was deleted", async () => {
    const file = await writeTranscript("-a-project");
    expect(await findTranscript(configDir, SID)).toBe(file);
    await rm(file);
    const logger = capturingLogger();

    expect(await findTranscript(configDir, SID, logger)).toBeUndefined();
    expect(logger.lines[0]).toContain("outcome=absent stale=true");
  });

  it("keeps config dirs apart: one account's transcript never answers another's", async () => {
    await writeTranscript("-a-project");
    const other = await mkdtemp(path.join(os.tmpdir(), "session-path-cache-other-"));
    try {
      expect(await findTranscript(configDir, SID)).toBeDefined();
      expect(await findTranscript(other, SID)).toBeUndefined();
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it("clearTranscriptPathCache forces the next lookup to scan", async () => {
    await writeTranscript("-a-project");
    const logger = capturingLogger();
    await findTranscript(configDir, SID, logger);
    clearTranscriptPathCache();
    await findTranscript(configDir, SID, logger);

    expect(outcomes(logger.lines)).toEqual(["found", "found"]);
  });
});

describe("withPrecompactHistory cache", () => {
  const record = (r: Record<string, unknown>) => JSON.stringify(r) + "\n";
  const compacted =
    record({
      type: "user",
      uuid: "u1",
      parentUuid: null,
      message: { role: "user", content: "first" },
    }) +
    record({
      type: "system",
      subtype: "compact_boundary",
      uuid: "b1",
      parentUuid: null,
      logicalParentUuid: "u1",
    }) +
    record({
      type: "user",
      uuid: "s1",
      parentUuid: "b1",
      isCompactSummary: true,
      message: { role: "user", content: "summary" },
    });
  const sdkMessages = [
    {
      type: "user",
      uuid: "s1",
      session_id: SID,
      isCompactSummary: true,
      message: { role: "user", content: "summary" },
    },
  ] as unknown as SessionMessage[];
  const precompactOutcomes = (lines: string[]) =>
    outcomes(lines.filter((line) => line.includes("[session/precompact-history]")));

  it("parses once and serves an unchanged transcript from the cache", async () => {
    await writeTranscript("-a-project", compacted);
    const logger = capturingLogger();

    const first = await withPrecompactHistory(SID, sdkMessages, configDir, logger);
    const second = await withPrecompactHistory(SID, sdkMessages, configDir, logger);

    expect(first.map((m) => m.uuid)).toEqual(["u1", "s1"]);
    expect(second.map((m) => m.uuid)).toEqual(["u1", "s1"]);
    expect(precompactOutcomes(logger.lines)).toEqual(["parsed", "hit"]);
  });

  it("re-parses when the transcript grew (size changed)", async () => {
    const file = await writeTranscript("-a-project", compacted);
    const logger = capturingLogger();
    await withPrecompactHistory(SID, sdkMessages, configDir, logger);

    await appendFile(
      file,
      record({
        type: "user",
        uuid: "u2",
        parentUuid: "s1",
        message: { role: "user", content: "later" },
      }),
    );
    await withPrecompactHistory(SID, sdkMessages, configDir, logger);

    expect(precompactOutcomes(logger.lines)).toEqual(["parsed", "parsed"]);
  });

  it("forgets the entry when the transcript became unreadable", async () => {
    const file = await writeTranscript("-a-project", compacted);
    await withPrecompactHistory(SID, sdkMessages, configDir);
    await rm(file);
    const logger = capturingLogger();

    // The path lookup now proves the file absent, so nothing is read at all.
    expect(await withPrecompactHistory(SID, sdkMessages, configDir, logger)).toBe(sdkMessages);
    expect(precompactOutcomes(logger.lines)).toEqual([]);
  });

  it("costs nothing for an uncompacted session", async () => {
    const plain = [{ type: "user", uuid: "x", message: {} }] as unknown as SessionMessage[];
    const logger = capturingLogger();
    expect(await withPrecompactHistory(SID, plain, configDir, logger)).toBe(plain);
    expect(logger.lines).toEqual([]);
  });
});

describe("debugSessionTiming", () => {
  it("is silent unless CLAUDE_AGENT_LOG_LEVEL=debug", () => {
    const log = vi.fn();
    debugSessionTiming({ log }, "list", "*", {}).phase("sdk-list");
    debugSessionTiming({ log }, "list", "*", { [SESSION_LOG_LEVEL_ENV]: "info" }).phase("sdk-list");
    expect(log).not.toHaveBeenCalled();

    debugSessionTiming({ log }, "list", "*", { [SESSION_LOG_LEVEL_ENV]: "DEBUG" }).phase(
      "sdk-list",
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(
      /^\[session\/list\] sessionId=\* phase=sdk-list durationMs=\d+/,
    );
  });
});
