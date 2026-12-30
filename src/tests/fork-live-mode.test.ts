/**
 * Upstream #1755: every fork of a live session starts in the source's LIVE
 * permission mode, never in the mode a transcript records. `session/set_mode`
 * reaches the transcript only with the next prompt, and a `_claude/forkAt` or
 * `_claude/rewind` copy ends at an older turn, so the copy can record a mode the
 * user has since left -- in the cases below, `bypassPermissions` while the
 * session is live in `plan`.
 *
 * And the other half (parity round 30, item 310, upstream #1922): a session that
 * is not live here never comes back in `bypassPermissions`.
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
      "bypassPermissions",
    );
    await agent.setSessionMode({ sessionId: sourceId, modeId: "plan" });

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

  describe("a session last prompted in bypass, reopened (#1922)", () => {
    const BYPASS = [user("p1", "bypassPermissions"), assistant("a1")];

    async function stored(lines = BYPASS) {
      const { ClaudeAcpAgent } = await import("../acp-agent.js");
      const agent: ClaudeAcpAgentType = new ClaudeAcpAgent(
        { sessionUpdate: async () => {} } as unknown as AcpClient,
        { log: () => {}, error: () => {} },
      );
      const sessionId = randomUUID();
      await fs.promises.writeFile(path.join(transcriptDir, `${sessionId}.jsonl`), lines.join("\n"));
      return { agent, params: { sessionId, cwd: projectDir, mcpServers: [] } };
    }
    const modeOption = (response: { configOptions?: unknown }) =>
      (response.configOptions as { id: string; currentValue: unknown }[]).find(
        (option) => option.id === "mode",
      )?.currentValue;

    it.each(["loadSession", "resumeSession", "unstable_forkSession"] as const)(
      "starts in the default mode on %s",
      async (method) => {
        const { agent, params } = await stored();

        const response = await agent[method](params);

        expect(startModes).toEqual(["default"]);
        expect(response.modes?.currentModeId).toBe("default");
        expect(modeOption(response)).toBe("default");
      },
    );

    it("starts in the mode the user's settings give a new session", async () => {
      await fs.promises.writeFile(
        path.join(tempDir, "settings.json"),
        JSON.stringify({ permissions: { defaultMode: "acceptEdits" } }),
      );
      const { agent, params } = await stored();

      await agent.loadSession(params);

      expect(startModes).toEqual(["acceptEdits"]);
    });

    const settingsMode = (defaultMode: string) =>
      fs.promises.writeFile(
        path.join(tempDir, "settings.json"),
        JSON.stringify({ permissions: { defaultMode } }),
      );
    /** `session/new` with the legacy resume option in its `_meta`. */
    const newWithResume = ({ sessionId, ...params }: { sessionId: string; cwd: string }) => ({
      ...params,
      mcpServers: [],
      _meta: { claudeCode: { options: { resume: sessionId } } },
    });

    // The user's own `defaultMode` is for new sessions (operator, 2026-12-30).
    it.each([
      ["last prompted in bypass", BYPASS],
      ["that records no mode", [JSON.stringify({ type: "user", uuid: "p1" })]],
    ])("does not take bypass from the user's settings in a session %s", async (_what, lines) => {
      await settingsMode("bypassPermissions");
      for (const reopen of [
        (s: Awaited<ReturnType<typeof stored>>) => s.agent.loadSession(s.params),
        (s: Awaited<ReturnType<typeof stored>>) => s.agent.resumeSession(s.params),
        (s: Awaited<ReturnType<typeof stored>>) => s.agent.unstable_forkSession(s.params),
        (s: Awaited<ReturnType<typeof stored>>) => s.agent.newSession(newWithResume(s.params)),
      ]) {
        const response = await reopen(await stored(lines));
        expect(response.modes?.currentModeId).toBe("default");
        expect(response.modes?.availableModes.map(({ id }) => id)).toContain("bypassPermissions");
      }
      expect(startModes).toEqual(["default", "default", "default", "default"]);
    });

    it("still starts a new session in the settings' bypass", async () => {
      await settingsMode("bypassPermissions");
      const { agent, params } = await stored();

      await agent.newSession({ cwd: params.cwd, mcpServers: [] });

      expect(startModes).toEqual(["bypassPermissions"]);
    });

    it("keeps the bypass of a live new session through a fork and a new start", async () => {
      await settingsMode("bypassPermissions");
      const { agent, params } = await stored();
      const { sessionId } = await agent.newSession({ cwd: params.cwd, mcpServers: [] });
      await fs.promises.writeFile(
        path.join(transcriptDir, `${sessionId}.jsonl`),
        BYPASS.join("\n"),
      );
      const cwd = path.join(tempDir, "other");
      await fs.promises.mkdir(cwd);

      await agent.unstable_forkSession({ sessionId, cwd: params.cwd, mcpServers: [] });
      await agent.loadSession({ sessionId, cwd, mcpServers: [] });

      expect(startModes).toEqual(Array(3).fill("bypassPermissions"));
    });

    it("still offers bypass, and goes to it when the client asks", async () => {
      const { agent, params } = await stored();
      const response = await agent.loadSession(params);
      expect(response.modes?.availableModes.map((mode) => mode.id)).toContain("bypassPermissions");

      const { configOptions } = await agent.setSessionConfigOption({
        sessionId: params.sessionId,
        configId: "mode",
        value: "bypassPermissions",
      });

      expect(modeOption({ configOptions })).toBe("bypassPermissions");
    });

    it("keeps bypass when a live session is only started again", async () => {
      const { agent, params } = await stored();
      await agent.loadSession(params);
      await agent.setSessionMode({ sessionId: params.sessionId, modeId: "bypassPermissions" });
      const cwd = path.join(tempDir, "other");
      await fs.promises.mkdir(cwd);

      await agent.loadSession({ ...params, cwd });

      expect(startModes).toEqual(["default", "bypassPermissions"]);
    });
  });
});
