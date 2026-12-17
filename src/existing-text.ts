import fs from "node:fs";
import path from "node:path";

/** Reads the text a Write is about to replace, or `null` when there is none to show. */
export type ReadExistingText = (filePath: string) => string | null;

/** Files above this are left out of the preview: a Write over a large file would put the
 *  whole old body into every tool_call and permission request, and the post-tool-use
 *  update (`toolUpdateFromDiffToolResponse`) sends the real patch anyway. 1 MiB is far
 *  above anything a model writes in one call. */
export const EXISTING_TEXT_MAX_BYTES = 1024 * 1024;

/** The current text of `filePath` (resolved against `cwd` when relative), for the
 *  `oldText` of a Write's diff before it runs. Without it the diff carries
 *  `oldText: null`, which a client draws as a new file: every line green and none of the
 *  lines the Write deletes (Zed discussion #47695, real turn 2026-12-15). `null` when the
 *  file is missing, not a regular file, larger than `EXISTING_TEXT_MAX_BYTES`, holds a NUL
 *  byte (binary), or cannot be read — the diff then stays a creation diff, as before.
 *  CRLF line endings are returned as LF (upstream #1859). */
export function readExistingTextFile(filePath: string, cwd?: string): string | null {
  const target = path.isAbsolute(filePath) ? filePath : cwd ? path.resolve(cwd, filePath) : null;
  if (target === null) return null;
  try {
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size > EXISTING_TEXT_MAX_BYTES) return null;
    const text = fs.readFileSync(target, "utf8");
    // Upstream #1859: CRLF is shown as LF, as Claude Code's own approval and the diff
    // after the Write show it, so only the lines that really differ show as changed.
    return text.includes("\u0000") ? null : text.replaceAll("\r\n", "\n");
  } catch {
    return null;
  }
}
