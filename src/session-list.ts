import { open, realpath } from "node:fs/promises";
import * as path from "node:path";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { sessionConfigDir } from "./kyomei-usage.js";
import { findTranscript } from "./transcript-path.js";

/** How much of a transcript's end is read for its folder. */
const TAIL_BYTES = 64 * 1024;

/** Claude Code cuts the encoded folder at this length and appends a hash. */
const MAX_PROJECT_NAME = 200;

/** Whether Claude Code keeps the transcripts of `cwd` in the project directory
 *  `name`. The encoding is lossy, so a name is compared and never decoded. */
function isProjectDirOf(name: string, cwd: string): boolean {
  const encoded = cwd.replace(/[^a-zA-Z0-9]/g, "-");
  return encoded.length <= MAX_PROJECT_NAME
    ? name === encoded
    : name.startsWith(`${encoded.slice(0, MAX_PROJECT_NAME)}-`);
}

async function readTail(file: string): Promise<string> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, TAIL_BYTES);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** The folder a transcript is stored for, from the `cwd` of its last records:
 *  that folder, or the one above it whose project directory holds the file. */
async function cwdFromTail(transcript: string): Promise<string | undefined> {
  const project = path.basename(path.dirname(transcript));
  const found = [...(await readTail(transcript)).matchAll(/"cwd":("(?:[^"\\]|\\.)*")/g)];
  for (const [, json] of found.reverse()) {
    let folder: string;
    try {
      folder = JSON.parse(json!) as string;
    } catch {
      continue;
    }
    if (!path.isAbsolute(folder)) continue;
    for (; ; folder = path.dirname(folder)) {
      if (isProjectDirOf(project, folder)) return folder;
      if (folder === path.dirname(folder)) break;
    }
  }
  return undefined;
}

/**
 * The folder to list `session` under, or undefined when nothing names one.
 *
 * - The SDK reads it from the first 64 KB of the transcript. A first prompt
 *   with a larger image leaves none there; the end of the file has it
 *   (upstream #1879).
 * - A transcript copied from another machine records that machine's folder. In
 *   a list for `requestedCwd` it gets that folder, where the client looks for it
 *   (upstream #1822). Only when it is stored for that folder: the SDK also
 *   lists the sessions of the repository's other worktrees, which keep theirs.
 */
export async function listedCwd(
  session: Pick<SDKSessionInfo, "sessionId" | "cwd">,
  requestedCwd: string | null | undefined,
): Promise<string | undefined> {
  const { sessionId, cwd } = session;
  if (cwd && (requestedCwd == null || cwd === requestedCwd)) return cwd;
  try {
    const transcript = await findTranscript(sessionConfigDir(), sessionId);
    if (!transcript) return cwd;
    if (!cwd) return await cwdFromTail(transcript);
    const project = path.basename(path.dirname(transcript));
    if (isProjectDirOf(project, cwd)) return cwd;
    // Claude Code resolves links before it names the directory.
    const requested = [requestedCwd!, await realpath(requestedCwd!).catch(() => requestedCwd!)];
    return requested.some((folder) => isProjectDirOf(project, folder)) ? requestedCwd! : cwd;
  } catch {
    // A transcript that went away or cannot be read: what the SDK said stands.
    return cwd;
  }
}
