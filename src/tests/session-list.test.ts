// Parity round 30, item 317 — `session/list`: a session whose folder the SDK
// does not find (upstream #1879), and one stored in the requested project by
// another machine (upstream #1822). The SDK itself lists a real store.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ClaudeAcpAgent, type AcpClient } from "../acp-agent.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import { transcriptUser, writeTranscript } from "./transcript-fixtures.js";

const ID = "aaaaaaaa-bbbb-4ccc-8ddd-000000000317";
let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "session-list-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(root, "config"));
  clearTranscriptPathCache();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const encoded = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");
const store = (project: string, records: Record<string, unknown>[]) =>
  writeTranscript(path.join(root, "config", "projects", project), ID, records);

async function list(cwd?: string) {
  const agent = new ClaudeAcpAgent({ sessionUpdate: async () => {} } as unknown as AcpClient, {
    log: () => {},
    error: () => {},
  });
  const { sessions } = await agent.listSessions(cwd === undefined ? {} : { cwd });
  return sessions.map((session) => [session.sessionId, session.cwd]);
}

/** A first prompt with a screenshot: Claude Code writes the `cwd` after the
 *  message, and the SDK looks for it in the first 64 KB only. */
const screenshot = (cwd: string) => ({
  type: "user",
  uuid: "u1",
  message: {
    role: "user",
    content: [
      { type: "text", text: "What is on this screenshot?" },
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: "A".repeat(100_000) },
      },
    ],
  },
  cwd,
});

it("lists a session that starts with a large image", async () => {
  await store("-shots-app", [screenshot("/shots/app")]);

  expect(await list()).toEqual([[ID, "/shots/app"]]);
});

it("reads the project folder from a record made in one of its subfolders", async () => {
  await store("-shots-app", [screenshot("/shots/app"), transcriptUser("u2", "x".repeat(70_000))]);
  // The end of the file names no folder now: nothing to list it under.
  expect(await list()).toEqual([]);

  await store("-shots-app", [
    screenshot("/shots/app"),
    transcriptUser("u2", "more", { cwd: "/shots/app/src/ui" }),
  ]);
  expect(await list()).toEqual([[ID, "/shots/app"]]);
});

it("never takes a folder that is not the one the transcript is stored for", async () => {
  await store("-shots-app", [screenshot("/etc/other")]);

  expect(await list()).toEqual([]);
});

it("reports the requested folder for a transcript recorded on another machine", async () => {
  const here = path.join(root, "project");
  await store(encoded(here), [transcriptUser("u1", "hi", { cwd: "/home/elsewhere/project" })]);

  expect(await list(here)).toEqual([[ID, here]]);
  expect(await list()).toEqual([[ID, "/home/elsewhere/project"]]);
});

it("keeps the recorded folder of two projects that share a store", async () => {
  // `/a/b-c` and `/a/b/c` encode to the same name.
  const here = path.join(root, "a", "b-c");
  const other = path.join(root, "a", "b", "c");
  await store(encoded(here), [transcriptUser("u1", "hi", { cwd: other })]);

  expect(await list(here)).toEqual([[ID, other]]);
});
