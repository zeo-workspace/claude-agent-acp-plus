/**
 * Upstream #1826: the title a fork inherited from its source.
 *
 * The SDK's `forkSession` writes the records it copied, each with `forkedFrom`,
 * then one `custom-title` record -- `"<source title> (fork)"` by default --
 * before any record of the fork's own. Claude Code never generates a title
 * over a custom title, so without this every fork of a session kept the same
 * title for good.
 */
import { createReadStream } from "node:fs";
import * as readline from "node:readline";

/**
 * The first `custom-title` of `filePath` if `forkedFrom` records come before
 * it; undefined for a session that is no fork. The read stops at that record,
 * or at the first user or assistant record without `forkedFrom`.
 */
export async function readForkTitle(filePath: string): Promise<string | undefined> {
  const input = createReadStream(filePath, { encoding: "utf8" });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let forked = false;
  try {
    for await (const line of lines) {
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!entry || typeof entry !== "object") continue;
      if (entry.type === "custom-title") {
        return forked && typeof entry.customTitle === "string" ? entry.customTitle : undefined;
      }
      if (entry.forkedFrom) forked = true;
      else if (entry.type === "user" || entry.type === "assistant") return undefined;
    }
    return undefined;
  } finally {
    input.destroy();
  }
}
