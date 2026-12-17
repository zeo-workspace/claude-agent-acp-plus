import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { AcpClient, toAcpNotifications, ToolUseCache, Logger } from "../acp-agent.js";
import { EXISTING_TEXT_MAX_BYTES, readExistingTextFile } from "../existing-text.js";
import { buildClaudePermissionPresentation } from "../permissions/presentation.js";
import { toolInfoFromToolUse } from "../tools.js";

// A Write over an existing file used to preview as a creation diff (oldText: null): the
// client drew the new content all green and never the lines the Write deletes. Found in
// a real turn through Plus 0.43.0 on 2026-12-15 (hub docs/assets/diff-before-approval-
// 2026-12-13/real-turn), while checking Zed discussion #47695.

const quietLogger: Logger = { log: () => {}, error: () => {} } as unknown as Logger;
const silentClient = { sessionUpdate: async () => {} } as unknown as AcpClient;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "write-preview-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function diffOf(content: unknown): { oldText: string | null; newText: string } | undefined {
  return (content as any[] | undefined)?.find((c) => c.type === "diff");
}

describe("a Write's preview carries the text it replaces", () => {
  it("in the permission request", () => {
    const file = path.join(dir, "notes.txt");
    writeFileSync(file, "release notes\n- nothing yet\n");
    const presentation = buildClaudePermissionPresentation({
      toolName: "Write",
      input: { file_path: file, content: "release notes\n- parse returns a typed error\n" },
      toolUseID: "toolu_write_perm",
      cwd: dir,
    } as any);
    expect(diffOf(presentation.toolCall.content)).toEqual({
      type: "diff",
      path: file,
      oldText: "release notes\n- nothing yet\n",
      newText: "release notes\n- parse returns a typed error\n",
    });
  });

  it("in the tool_call emitted for the streamed tool_use", () => {
    const file = path.join(dir, "notes.txt");
    writeFileSync(file, "old body\n");
    const toolUseCache: ToolUseCache = {};
    const notifications = toAcpNotifications(
      [
        {
          type: "tool_use" as const,
          id: "toolu_write_stream",
          name: "Write",
          input: { file_path: file, content: "new body\n" },
        },
      ],
      "assistant",
      "test-session",
      toolUseCache,
      silentClient,
      quietLogger,
      { cwd: dir },
    );
    const call = notifications.find((n) => (n.update as any).toolCallId === "toolu_write_stream");
    expect(diffOf((call?.update as any)?.content)).toMatchObject({
      oldText: "old body\n",
      newText: "new body\n",
    });
  });

  it("stays a creation diff for a file that does not exist yet", () => {
    const file = path.join(dir, "new.txt");
    const presentation = buildClaudePermissionPresentation({
      toolName: "Write",
      input: { file_path: file, content: "hello\n" },
      toolUseID: "toolu_write_new",
      cwd: dir,
    } as any);
    expect(diffOf(presentation.toolCall.content)?.oldText).toBeNull();
  });

  it("is not read without a reader (the streamed-input refinement path)", () => {
    const file = path.join(dir, "notes.txt");
    writeFileSync(file, "old\n");
    const info = toolInfoFromToolUse(
      { id: "t", name: "Write", input: { file_path: file, content: "new\n" } },
      false,
      dir,
    );
    expect(diffOf(info.content)?.oldText).toBeNull();
  });
});

describe("readExistingTextFile", () => {
  it("reads a text file, resolving a relative path against cwd", () => {
    writeFileSync(path.join(dir, "a.txt"), "text\n");
    expect(readExistingTextFile(path.join(dir, "a.txt"))).toBe("text\n");
    expect(readExistingTextFile("a.txt", dir)).toBe("text\n");
  });

  it("returns null for a relative path without cwd, a missing file, or a directory", () => {
    expect(readExistingTextFile("a.txt")).toBeNull();
    expect(readExistingTextFile(path.join(dir, "missing.txt"))).toBeNull();
    expect(readExistingTextFile(dir)).toBeNull();
  });

  it("returns null for a binary file and for one above the size cap", () => {
    writeFileSync(path.join(dir, "bin"), Buffer.from([0x41, 0x00, 0x42]));
    expect(readExistingTextFile(path.join(dir, "bin"))).toBeNull();
    writeFileSync(path.join(dir, "big.txt"), "x".repeat(EXISTING_TEXT_MAX_BYTES + 1));
    expect(readExistingTextFile(path.join(dir, "big.txt"))).toBeNull();
  });

  // Upstream #1859: Claude Code's own approval and the diff after the Write show CRLF as
  // LF, so the preview does too -- else every line of a CRLF file shows as changed.
  it("shows a CRLF file's text with LF line endings", () => {
    writeFileSync(path.join(dir, "crlf.txt"), "one\r\ntwo\r\n");
    expect(readExistingTextFile(path.join(dir, "crlf.txt"))).toBe("one\ntwo\n");
  });
});
