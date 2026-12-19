/**
 * ACP v1 session cursors (upstream #1658, #1704, #1792) and plus's
 * `_claude/restoreFiles`: the cursors a replay announces, `session/fork` at a
 * cursor, and the file restore a `before:` cursor advertises. The live half
 * (cursors as turns run) is in session-cursors-live.test.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { makeMockQuery } from "./helpers.js";

const { querySpy, forkSpy, messagesSpy } = vi.hoisted(() => ({
  querySpy: vi.fn(),
  forkSpy: vi.fn(),
  messagesSpy: vi.fn(),
}));

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<any>("@anthropic-ai/claude-agent-sdk");
  return { ...actual, query: querySpy, forkSession: forkSpy, getSessionMessages: messagesSpy };
});

const user = (uuid: string, text = uuid) => ({
  type: "user",
  uuid,
  origin: { kind: "human" },
  permissionMode: "bypassPermissions",
  message: { role: "user", content: [{ type: "text", text }] },
});
const assistant = (uuid: string) => ({
  type: "assistant",
  uuid,
  message: { role: "assistant", model: "claude-x", content: [{ type: "text", text: uuid }] },
});
const RECORDS = [user("p1"), assistant("a1"), user("p2"), assistant("a2")];
const ROWS = RECORDS.map((record) => ({ ...record, parent_tool_use_id: null }));

const RESTORE_META = { "_claude/restoreFiles": { version: 1 } };

describe("session cursors on ACP v1", () => {
  let tempDir: string;
  let projectDir: string;
  let transcriptDir: string;
  let originalConfigDir: string | undefined;
  let startModes: (string | undefined)[];
  let updates: Array<Record<string, any>>;

  beforeAll(async () => {
    await import("../acp-agent.js");
  }, 30_000);

  beforeEach(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "session-cursors-"));
    originalConfigDir = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = tempDir;
    projectDir = path.join(tempDir, "project");
    transcriptDir = path.join(tempDir, "projects", "-project");
    await fs.promises.mkdir(projectDir, { recursive: true });
    await fs.promises.mkdir(transcriptDir, { recursive: true });
    startModes = [];
    updates = [];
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

  async function agentFor(cursors: boolean) {
    const { ClaudeAcpAgent } = await import("../acp-agent.js");
    const client = {
      sessionUpdate: async (notification: { update: Record<string, any> }) => {
        updates.push(notification.update);
      },
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
    } as unknown as AcpClient;
    const agent: ClaudeAcpAgentType = new ClaudeAcpAgent(client, {
      log: () => {},
      error: () => {},
    });
    await agent.initialize({
      protocolVersion: 1,
      clientCapabilities: cursors ? { session: { cursors: {} } } : {},
    } as any);
    return agent;
  }

  /** A loaded session, its history replayed, then put in `mode`. */
  async function loaded(cursors = true, mode = "default") {
    const agent = await agentFor(cursors);
    const sessionId = randomUUID();
    await fs.promises.writeFile(
      path.join(transcriptDir, `${sessionId}.jsonl`),
      RECORDS.map((r) => JSON.stringify(r)).join("\n") + "\n",
    );
    await agent.loadSession({ sessionId, cwd: projectDir, mcpServers: [] });
    await agent.setSessionMode({ sessionId, modeId: mode });
    return { agent, sessionId };
  }

  const cursorUpdates = () => updates.filter((u) => u.sessionUpdate === "cursor_update");

  describe("initialize", () => {
    async function capabilityMeta(clientCapabilities: Record<string, unknown>) {
      const { ClaudeAcpAgent } = await import("../acp-agent.js");
      const agent = new ClaudeAcpAgent({} as unknown as AcpClient, {
        log: () => {},
        error: () => {},
      });
      const response = await agent.initialize({ protocolVersion: 1, clientCapabilities } as any);
      return response.agentCapabilities?._meta ?? {};
    }

    it("advertises _claude/restoreFiles to a client that declared session.cursors", async () => {
      // A client knows the restore exists before any cursor arrives.
      expect(await capabilityMeta({ session: { cursors: {} } })).toMatchObject(RESTORE_META);
    });

    it("does not advertise _claude/restoreFiles to a client without cursors", async () => {
      // Without cursors no cursorId exists to address a restore with.
      expect(await capabilityMeta({})).not.toHaveProperty(["_claude/restoreFiles"]);
    });
  });

  describe("a replay", () => {
    it("announces a cursor before each user message but the first, and the end cursor", async () => {
      await loaded();

      expect(cursorUpdates()).toEqual([
        {
          sessionUpdate: "cursor_update",
          cursorId: "before:p2",
          capabilities: { fork: { _meta: RESTORE_META } },
          anchor: { type: "user_message", messageId: "p2", position: "before" },
        },
        {
          sessionUpdate: "cursor_update",
          cursorId: "after:a2",
          capabilities: { fork: {} },
          anchor: { type: "agent_message", messageId: "a2", position: "after" },
        },
      ]);
    });

    it("announces the cursor after the user message it is anchored to", async () => {
      await loaded();

      const kinds = updates.map((u) =>
        u.sessionUpdate === "cursor_update" ? u.cursorId : `${u.sessionUpdate}:${u.messageId}`,
      );
      const message = kinds.indexOf("user_message_chunk:p2");
      expect(message).toBeGreaterThanOrEqual(0);
      expect(kinds.indexOf("before:p2")).toBeGreaterThan(message);
      expect(kinds.indexOf("before:p2")).toBeLessThan(kinds.indexOf("agent_message_chunk:a2"));
    });

    it("sends no cursor_update to a client that did not declare session.cursors", async () => {
      await loaded(false);

      expect(updates.length).toBeGreaterThan(0);
      expect(cursorUpdates()).toEqual([]);
    });
  });

  describe("session/fork at a cursor", () => {
    it("copies the history before the cursor's user message, in the live mode", async () => {
      const { agent, sessionId } = await loaded(true, "plan");

      const response = await agent.unstable_forkSession({
        sessionId,
        cwd: projectDir,
        mcpServers: [],
        cursorId: "before:p2",
      });

      expect(forkSpy).toHaveBeenCalledWith(sessionId, { upToMessageId: "a1" });
      // Upstream #1755: the transcript records bypassPermissions; the source is live in plan.
      expect(startModes.at(-1)).toBe("plan");
      expect(response.modes?.currentModeId).toBe("plan");
    });

    it("copies the whole history up to the end cursor's entry", async () => {
      const { agent, sessionId } = await loaded();

      await agent.unstable_forkSession({
        sessionId,
        cwd: projectDir,
        mcpServers: [],
        cursorId: "after:a2",
      });

      expect(forkSpy).toHaveBeenCalledWith(sessionId, { upToMessageId: "a2" });
    });

    it.each(["before:p1", "before:nope", "after:nope", "p2", "before:"])(
      "refuses %j, a cursor the agent did not issue, and forks nothing",
      async (cursorId) => {
        const { agent, sessionId } = await loaded();

        await expect(
          agent.unstable_forkSession({ sessionId, cwd: projectDir, mcpServers: [], cursorId }),
        ).rejects.toMatchObject({ code: -32602 });
        expect(forkSpy).not.toHaveBeenCalled();
      },
    );

    it("still forks at a _claude/forkAt turn for a client without cursors", async () => {
      const { agent, sessionId } = await loaded(false);

      await agent.unstable_forkSession({
        sessionId,
        cwd: projectDir,
        mcpServers: [],
        _meta: { "_claude/forkAt": { turn: 1 } },
      });

      expect(forkSpy).toHaveBeenCalledWith(sessionId, { upToMessageId: "a1" });
    });
  });

  describe("_claude/restoreFiles", () => {
    it("restores the files to their state before the cursor's user message", async () => {
      const { agent, sessionId } = await loaded();
      const rewindFiles = vi.fn(async () => ({
        canRewind: true,
        filesChanged: ["src/a.ts"],
        insertions: 2,
        deletions: 5,
        skippedForFailedBackup: 1,
      }));
      (agent as any).sessions[sessionId].query.rewindFiles = rewindFiles;

      const result = await agent.restoreFiles({ sessionId, cursorId: "before:p2" });

      expect(rewindFiles).toHaveBeenLastCalledWith("p2", undefined);
      expect(result).toEqual({
        status: "restored",
        filesChanged: ["src/a.ts"],
        insertions: 2,
        deletions: 5,
        skippedForFailedBackup: 1,
      });
    });

    it("names the files from a dry run, as Claude Code's answer to a restore does not", async () => {
      const { agent, sessionId } = await loaded();
      // The two answers as CLI 2.1.351 gives them.
      const rewindFiles = vi.fn(async (_uuid: string, options?: { dryRun?: boolean }) =>
        options?.dryRun
          ? { canRewind: true, filesChanged: ["deleted.txt"], insertions: 0, deletions: 1 }
          : { canRewind: true, skippedLinks: 0 },
      );
      (agent as any).sessions[sessionId].query.rewindFiles = rewindFiles;

      await expect(agent.restoreFiles({ sessionId, cursorId: "before:p2" })).resolves.toEqual({
        status: "restored",
        filesChanged: ["deleted.txt"],
        insertions: 0,
        deletions: 1,
      });
      expect(rewindFiles.mock.calls.map(([, options]) => !!options?.dryRun)).toEqual([true, false]);
    });

    it("still restores when the dry run fails", async () => {
      const { agent, sessionId } = await loaded();
      (agent as any).sessions[sessionId].query.rewindFiles = vi.fn(
        async (_uuid: string, options?: { dryRun?: boolean }) => {
          if (options?.dryRun) throw new Error("no preview");
          return { canRewind: true };
        },
      );

      await expect(agent.restoreFiles({ sessionId, cursorId: "before:p2" })).resolves.toMatchObject(
        { status: "restored", filesChanged: [] },
      );
    });

    it("reports a restore Claude Code refuses as failed", async () => {
      const { agent, sessionId } = await loaded();
      (agent as any).sessions[sessionId].query.rewindFiles = vi.fn(async () => ({
        canRewind: false,
        error: "No file checkpoint found for this message.",
      }));

      await expect(agent.restoreFiles({ sessionId, cursorId: "before:p2" })).resolves.toEqual({
        status: "failed",
        message: "No file checkpoint found for this message.",
      });
    });

    it("reports a restore that throws as failed", async () => {
      const { agent, sessionId } = await loaded();
      (agent as any).sessions[sessionId].query.rewindFiles = vi.fn(async () => {
        throw new Error("Query closed");
      });

      await expect(agent.restoreFiles({ sessionId, cursorId: "before:p2" })).resolves.toEqual({
        status: "failed",
        message: "Query closed",
      });
    });

    it("refuses while a turn runs, as _claude/rewind does", async () => {
      const { agent, sessionId } = await loaded();
      const rewindFiles = vi.fn();
      const session = (agent as any).sessions[sessionId];
      session.query.rewindFiles = rewindFiles;
      session.activeTurn = {};

      await expect(agent.restoreFiles({ sessionId, cursorId: "before:p2" })).resolves.toEqual({
        status: "busy",
      });
      expect(rewindFiles).not.toHaveBeenCalled();
    });

    it("refuses an end cursor, which names no user message", async () => {
      const { agent, sessionId } = await loaded();

      await expect(agent.restoreFiles({ sessionId, cursorId: "after:a2" })).rejects.toMatchObject({
        code: -32602,
      });
    });

    it("refuses a session that is not live here", async () => {
      const agent = await agentFor(true);

      await expect(
        agent.restoreFiles({ sessionId: randomUUID(), cursorId: "before:p2" }),
      ).rejects.toMatchObject({ code: -32602 });
    });
  });
});
