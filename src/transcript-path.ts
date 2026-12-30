import { access, readdir } from "node:fs/promises";
import * as path from "node:path";
import { debugSessionTiming } from "./session-timing.js";

type TranscriptLookupLogger = {
  log: (...args: unknown[]) => void;
};

/** Upper bound on remembered paths, so a long-lived adapter cannot grow the map
 *  without limit; the oldest entry goes first. A miss only costs a rescan. */
const TRANSCRIPT_PATH_CACHE_LIMIT = 1024;

/** `configDir + NUL + sessionId` -> the transcript path last found for it.
 *  Only positive results are kept: "not there" is always proved by a fresh scan,
 *  because the recreate path in acp-agent.ts starts a NEW session on that proof. */
const transcriptPathCache = new Map<string, string>();

/** Forget every remembered transcript path (tests, or after a bulk move). */
export function clearTranscriptPathCache(): void {
  transcriptPathCache.clear();
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether `sessionId` is one plain file name on every system. An id comes from
 * the client: `../../x` would name a file outside the project directories, and
 * its model and mode would be read and logged. Upstream #1876 and PR #1971.
 */
function isPlainFileName(sessionId: string): boolean {
  return (
    sessionId !== "" &&
    sessionId !== "." &&
    sessionId !== ".." &&
    !sessionId.includes("\0") &&
    path.posix.basename(sessionId) === sessionId &&
    path.win32.basename(sessionId) === sessionId
  );
}

/** `<configDir>/projects/<any project>/<sessionId>.jsonl` -- where the SDK looks
 *  when `getSessionMessages` is called without a directory.
 *
 *  The scan is O(project directories) per call, and the load path calls it
 *  several times per session; the path found is remembered per (configDir,
 *  sessionId) and re-checked for existence before it is trusted, so a deleted or
 *  moved transcript falls back to the scan. */
export async function findTranscript(
  configDir: string,
  sessionId: string,
  logger?: TranscriptLookupLogger,
): Promise<string | undefined> {
  // Every path built from a session id starts from the transcript found here.
  if (!isPlainFileName(sessionId)) return undefined;
  const timing = debugSessionTiming(logger, "transcript-lookup", sessionId);
  const key = `${configDir}\0${sessionId}`;
  const cached = transcriptPathCache.get(key);
  if (cached !== undefined) {
    if (await exists(cached)) {
      timing.phase("lookup", " outcome=hit");
      return cached;
    }
    transcriptPathCache.delete(key);
  }
  const stale = cached !== undefined;

  const projects = path.join(configDir, "projects");
  let entries: string[];
  try {
    entries = await readdir(projects);
  } catch {
    timing.phase("lookup", ` outcome=no-projects-dir stale=${stale}`);
    return undefined;
  }
  for (const entry of entries) {
    const candidate = path.join(projects, entry, `${sessionId}.jsonl`);
    if (await exists(candidate)) {
      if (transcriptPathCache.size >= TRANSCRIPT_PATH_CACHE_LIMIT) {
        const oldest = transcriptPathCache.keys().next().value;
        if (oldest !== undefined) transcriptPathCache.delete(oldest);
      }
      transcriptPathCache.set(key, candidate);
      timing.phase("lookup", ` outcome=found stale=${stale} projects=${entries.length}`);
      return candidate;
    }
  }
  timing.phase("lookup", ` outcome=absent stale=${stale} projects=${entries.length}`);
  return undefined;
}
