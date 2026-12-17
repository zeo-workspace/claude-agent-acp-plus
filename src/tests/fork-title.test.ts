/**
 * Upstream #1826: every fork of a session got the same title, "<source title>
 * (fork)". The SDK's `forkSession` writes that as a custom title, Claude Code
 * never generates a title over a custom title, and plus treated it as the
 * session's settled title. A fork's inherited title is now a placeholder until
 * the fork has a title of its own, generated from its own prompts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { readForkTitle } from "../fork-title.js";
import { SessionTitles } from "../session-titles.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/claude-agent-sdk")>();
  return { ...actual, getSessionInfo: vi.fn() };
});

const FORK = "11111111-2222-3333-4444-555555555555";
const line = (record: object) => JSON.stringify(record);
const forkLines = [
  line({ type: "user", forkedFrom: { sessionId: "src" }, message: { content: "hi" } }),
  line({ type: "assistant", forkedFrom: { sessionId: "src" }, message: { content: [] } }),
  line({ type: "custom-title", customTitle: "Parser search (fork)", sessionId: FORK }),
];

let configDir: string;
let originalConfigDir: string | undefined;
beforeEach(() => {
  configDir = mkdtempSync(path.join(tmpdir(), "fork-title-"));
  originalConfigDir = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = configDir;
  vi.mocked(getSessionInfo).mockReset();
});
afterEach(() => {
  if (originalConfigDir) process.env.CLAUDE_CONFIG_DIR = originalConfigDir;
  else delete process.env.CLAUDE_CONFIG_DIR;
  rmSync(configDir, { recursive: true, force: true });
});

function transcript(lines: string[]): string {
  const dir = path.join(configDir, "projects", "-p");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${FORK}.jsonl`);
  writeFileSync(file, lines.join("\n") + "\n");
  return file;
}

describe("readForkTitle", () => {
  it("reads the title a fork wrote after its copied records", async () => {
    expect(await readForkTitle(transcript(forkLines))).toBe("Parser search (fork)");
  });

  it("gives none for a session that is no fork, renamed or not", async () => {
    const own = line({ type: "user", message: { content: "hi" } });
    expect(await readForkTitle(transcript([own]))).toBeUndefined();
    expect(
      await readForkTitle(transcript([own, line({ type: "custom-title", customTitle: "Mine" })])),
    ).toBeUndefined();
  });
});

describe("a fork's title (#1826)", () => {
  function titled(customTitle: string) {
    transcript(forkLines);
    vi.mocked(getSessionInfo).mockResolvedValue({
      sessionId: FORK,
      customTitle,
      summary: customTitle,
      lastModified: 1,
    } as any);
    const published: string[] = [];
    const generateSessionTitle = vi.fn(async () => "Simulator code signing error");
    const renameSession = vi.fn(async () => {});
    const session: any = {
      cwd: "/p",
      queryClosed: false,
      cancelled: false,
      query: { generateSessionTitle, renameSession },
    };
    const agent: any = {
      sessions: { [FORK]: session },
      logger: { log: () => {}, error: () => {} },
      client: {
        sessionUpdate: async (n: any) => {
          if (n.update.sessionUpdate === "session_info_update") published.push(n.update.title);
        },
      },
    };
    const titles = new SessionTitles(agent, FORK);
    session.titles = titles;
    return { titles, session, published, generateSessionTitle, renameSession };
  }
  const prompt = [{ type: "text" as const, text: "Why does the simulator refuse to sign?" }];

  it("replaces the inherited title with one of its own, stored with rename_session", async () => {
    const t = titled("Parser search (fork)");

    t.titles.onPromptQueued(t.session, prompt);
    await vi.waitFor(() => expect(t.published).toEqual(["Simulator code signing error"]));
    expect(t.generateSessionTitle).toHaveBeenCalledWith(expect.any(String), { persist: false });
    expect(t.renameSession).toHaveBeenCalledWith("Simulator code signing error", FORK);
  });

  it("keeps a name the user gave the fork", async () => {
    const t = titled("My own name");

    t.titles.onPromptQueued(t.session, prompt);
    await vi.waitFor(() => expect(t.published).toEqual(["My own name"]));
    expect(t.generateSessionTitle).not.toHaveBeenCalled();
  });
});
