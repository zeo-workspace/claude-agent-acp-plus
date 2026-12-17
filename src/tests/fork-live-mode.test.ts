/**
 * Upstream #1755: every fork of a live session starts in the source's LIVE
 * permission mode, never in the mode a transcript records. `session/set_mode`
 * reaches the transcript only with the next prompt, and a `_claude/forkAt` or
 * `_claude/rewind` copy ends at an older turn, so the copy can record a mode the
 * user has since left -- in the cases below, `bypassPermissions` while the
 * session is live in `plan`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { makeMockQuery } from "./helpers.js";

const { querySpy, forkSpy, messagesSpy } = vi.hoisted(() => {
  // ALLOW_BYPASS is computed when permissions/modes.ts loads: false for root
  // unless IS_SANDBOX is set. These cases start sessions in bypassPermissions,
  // so they must not depend on the uid -- act runs the suite as root.
  vi.stubEnv("IS_SANDBOX", "1");
  return { querySpy: vi.fn(), forkSpy: vi.fn(), messagesSpy: vi.fn() };
});

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<any>("@anthropic-ai/claude-agent-sdk");
  return {
    ...actual,
    query: querySpy,
    forkSession: forkSpy,
    getSessionMessages: messagesSpy,
  };
});

const user = (uuid: string, permissionMode: string) =>
  JSON.stringify({
    type: "user",
    uuid,
    origin: { kind: "human" },
    permissionMode,
    message: { role: "user", content: [{ type: "text", text: uuid }] },
  });
const assistant = (uuid: string) =>
  JSON.stringify({
    type: "assistant",
    uuid,
    message: { role: "assistant", model: "claude-x", content: [{ type: "text", text: uuid }] },
  });

/** Turn 1 recorded in bypass, turn 2 in plan: the user lowered the mode. */
const LINES = [
  user("p1", "bypassPermissions"),
  assistant("a1"),
  user("p2", "plan"),
  assistant("a2"),
];
const ROWS = LINES.map((line) => {
  const record = JSON.parse(line);
  return { ...record, parent_tool_use_id: null };
});

describe("a fork of a live session starts in its live mode (#1755)", () => {
  let tempDir: string;
  let projectDir: string;
  let transcriptDir: string;
  let originalConfigDir: string | undefined;
  let startModes: (string | undefined)[];

  beforeAll(async () => {
    await import("../acp-agent.js");
  }, 30_000);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "fork-live-mode-"));
    originalConfigDir = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = tempDir;
    projectDir = path.join(tempDir, "project");
    transcriptDir = path.join(tempDir, "projects", "-project");
    await fs.promises.mkdir(projectDir, { recursive: true });
    await fs.promises.mkdir(transcriptDir, { recursive: true });
    startModes = [];
    querySpy.mockReset();
    querySpy.mockImplementation(({ options }: any) => {
      startModes.push(options.permissionMode);
      return makeMockQuery({
        initializationResult: async () => ({
          models: [{ value: "claude-x", displayName: "X", description: "" }],
        }),
      }) as any;
    });
    messagesSpy.mockReset();
    messagesSpy.mockResolvedValue(ROWS);
    // The SDK's copy: the transcript up to `upToMessageId`, or all of it.
    forkSpy.mockReset();
    forkSpy.mockImplementation(async (id: string, opts?: { upToMessageId?: string }) => {
      const lines = (await fs.promises.readFile(path.join(transcriptDir, `${id}.jsonl`), "utf8"))
        .trim()
        .split("\n");
      const end = opts?.upToMessageId
        ? lines.findIndex((l) => JSON.parse(l).uuid === opts.upToMessageId) + 1
        : lines.length;
      const sessionId = randomUUID();
      await fs.promises.writeFile(
        path.join(transcriptDir, `${sessionId}.jsonl`),
        lines.slice(0, end).join("\n") + "\n",
      );
      return { sessionId };
    });
    vi.resetModules();
  });

  afterEach(async () => {
    if (originalConfigDir) process.env.CLAUDE_CONFIG_DIR = originalConfigDir;
    else delete process.env.CLAUDE_CONFIG_DIR;
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  });

  /** A live session resumed from `lines`, then put in `mode` with no prompt since. */
  async function liveSource(lines: string[], mode: string) {
    const { ClaudeAcpAgent } = await import("../acp-agent.js");
    const client = {
      sessionUpdate: async () => {},
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
    } as unknown as AcpClient;
    const agent: ClaudeAcpAgentType = new ClaudeAcpAgent(client, {
      log: () => {},
      error: () => {},
    });
    const sourceId = randomUUID();
    await fs.promises.writeFile(
      path.join(transcriptDir, `${sourceId}.jsonl`),
      lines.join("\n") + "\n",
    );
    await agent.resumeSession({ sessionId: sourceId, cwd: projectDir, mcpServers: [] });
    await agent.setSessionMode({ sessionId: sourceId, modeId: mode });
    return { agent, sourceId };
  }

  it("a whole fork starts in the live mode, not the transcript's bypass", async () => {
    const { agent, sourceId } = await liveSource(
      [user("p1", "bypassPermissions"), assistant("a1")],
      "plan",
    );
    expect(startModes).toEqual(["bypassPermissions"]);

    const response = await agent.unstable_forkSession({
      sessionId: sourceId,
      cwd: projectDir,
      mcpServers: [],
    });

    expect(startModes[1]).toBe("plan");
    expect(response.modes?.currentModeId).toBe("plan");
    // As after a restart: plan returns to the mode the source left for it.
    expect((agent as any).sessions[response.sessionId].prePlanMode).toBe("bypassPermissions");
  });

  it("a _claude/forkAt fork at an older turn starts in the live mode, not that turn's", async () => {
    const { agent, sourceId } = await liveSource(LINES, "default");

    const response = await agent.unstable_forkSession({
      sessionId: sourceId,
      cwd: projectDir,
      mcpServers: [],
      _meta: { "_claude/forkAt": { turn: 1 } },
    });

    // The copy ends at turn 1, which recorded bypassPermissions.
    expect(forkSpy).toHaveBeenCalledWith(sourceId, { upToMessageId: "a1" });
    expect(startModes[1]).toBe("default");
    expect(response.modes?.currentModeId).toBe("default");
  });

  it("the session a _claude/rewind names starts in the source's live mode", async () => {
    const { agent, sourceId } = await liveSource(LINES, "default");

    const result = await agent.rewind({
      sessionId: sourceId,
      at: { turn: 1 },
      restoreFiles: false,
    });
    expect(result.status).toBe("rewound");
    const rewoundId = (result as { sessionId: string }).sessionId;

    const response = await agent.resumeSession({
      sessionId: rewoundId,
      cwd: projectDir,
      mcpServers: [],
    });

    expect(startModes[1]).toBe("default");
    expect(response.modes?.currentModeId).toBe("default");
    // Consumed once: a later resume of the same id is a plain resume.
    expect((agent as any).forkSourceModes.has(rewoundId)).toBe(false);
  });

  it("a fork of a session that is not live starts in the transcript's mode", async () => {
    const { ClaudeAcpAgent } = await import("../acp-agent.js");
    const agent: ClaudeAcpAgentType = new ClaudeAcpAgent(
      { sessionUpdate: async () => {} } as unknown as AcpClient,
      { log: () => {}, error: () => {} },
    );
    const sourceId = randomUUID();
    await fs.promises.writeFile(path.join(transcriptDir, `${sourceId}.jsonl`), LINES.join("\n"));

    await agent.unstable_forkSession({ sessionId: sourceId, cwd: projectDir, mcpServers: [] });

    expect(startModes).toEqual(["plan"]);
  });

  it("a recreated live session keeps its live mode", async () => {
    const { agent, sourceId } = await liveSource(
      [user("p1", "bypassPermissions"), assistant("a1")],
      "plan",
    );
    // Another cwd changes the fingerprint: the session is torn down and started again.
    const otherDir = path.join(tempDir, "other");
    await fs.promises.mkdir(otherDir);

    const response = await agent.resumeSession({
      sessionId: sourceId,
      cwd: otherDir,
      mcpServers: [],
    });

    expect(startModes[1]).toBe("plan");
    expect(response.modes?.currentModeId).toBe("plan");
  });
});
