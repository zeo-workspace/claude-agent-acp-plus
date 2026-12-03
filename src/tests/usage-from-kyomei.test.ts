import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fsp } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { SessionNotification } from "@agentclientprotocol/sdk/unstable";
import { ClaudeAcpAgent, type AcpClient } from "../acp-agent.js";
import { Pushable } from "../utils.js";
import { NO_PLAN_RATE_LIMITS } from "./helpers.js";
import {
  mockSessionState,
  successfulResultMessage,
  userEcho,
  wrapQuery,
} from "./session-doubles.js";

/**
 * A kyomei folder's bars come from kyomei, never from the CLI (2026-12-03).
 *
 * The turn's end is the border every session crosses, and before this it always
 * asked the CLI -- one usage request per turn per session, on the token kyomei
 * shares between all of them. The fake kyomei is a real executable (a shell
 * script printing JSON) behind KYOMEI_BIN, so the spawn path itself runs.
 */

vi.mock("../tools.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools.js")>();
  return { ...actual, registerHookCallback: vi.fn() };
});

const USAGE_METHOD = "usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET";
const SESSION_ID = "kyomei-session";

function quotaPayloads(notifications: SessionNotification[]): Record<string, unknown>[] {
  return notifications
    .map((n) => (n.update as Record<string, any>)?._meta?.["_claude/rateLimit"])
    .filter((p): p is Record<string, unknown> => Boolean(p));
}

describe("usage bars for a kyomei folder", () => {
  let notifications: SessionNotification[];
  let agent: ClaudeAcpAgent;
  let scratch: string;
  let configDir: string;
  const saved: Record<string, string | undefined> = {};

  async function fakeKyomei(payload: unknown): Promise<void> {
    const json = path.join(scratch, "list.json");
    await fsp.writeFile(json, JSON.stringify(payload));
    const bin = path.join(scratch, "kyomei");
    await fsp.writeFile(bin, `#!/bin/sh\n[ "$1 $2" = "list --json" ] || exit 9\ncat '${json}'\n`, {
      mode: 0o755,
    });
    process.env.KYOMEI_BIN = bin;
  }

  /** What kyomei writes into a folder: an access token and no refresh token. */
  async function badge(oauth: Record<string, unknown>): Promise<void> {
    await fsp.mkdir(configDir, { recursive: true });
    await fsp.writeFile(
      path.join(configDir, ".credentials.json"),
      JSON.stringify({ claudeAiOauth: oauth }),
    );
  }

  function delivered(usage?: unknown) {
    return {
      schemaVersion: 1,
      accounts: [{ number: 1, deliveries: [configDir], ...(usage ? { usage } : {}) }],
    };
  }

  async function runTurn(usage: ReturnType<typeof vi.fn>) {
    const input = new Pushable<any>();
    async function* oneTurn() {
      const { value } = await input[Symbol.asyncIterator]().next();
      yield userEcho(value);
      yield successfulResultMessage();
      yield { type: "system", subtype: "session_state_changed", state: "idle" };
    }
    const query = Object.assign(wrapQuery(oneTurn()), { [USAGE_METHOD]: usage });
    agent.sessions[SESSION_ID] = mockSessionState({ query, input }, agent);
    await agent.prompt({ sessionId: SESSION_ID, prompt: [{ type: "text", text: "hi" }] });
    await agent.sessions[SESSION_ID]?.consumer;
  }

  beforeEach(async () => {
    scratch = await fsp.mkdtemp(path.join(os.tmpdir(), "kyomei-usage-"));
    configDir = path.join(scratch, "projects", "p-1", "claude");
    for (const name of ["KYOMEI_BIN", "CLAUDE_CONFIG_DIR", "CLAUDE_ACP_QUOTA_POLL_MS"]) {
      saved[name] = process.env[name];
    }
    process.env.CLAUDE_CONFIG_DIR = configDir;
    await badge({ accessToken: "sk-ant-oat01-test", expiresAt: 1 });
    process.env.CLAUDE_ACP_QUOTA_POLL_MS = "0";
    notifications = [];
    agent = new ClaudeAcpAgent(
      {
        sessionUpdate: async (n: SessionNotification) => {
          notifications.push(n);
        },
        requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
        readTextFile: async () => ({ content: "" }),
        writeTextFile: async () => ({}),
      } as unknown as AcpClient,
      { log: () => {}, error: () => {} },
    );
  });

  afterEach(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    await fsp.rm(scratch, { recursive: true, force: true });
  });

  it("publishes kyomei's reading at a turn's end and never asks the CLI", async () => {
    await fakeKyomei(
      delivered({
        windows: [{ name: "seven_day", percent: 26, resetsAt: "2026-12-10T08:00:00Z" }],
        readAt: "2026-12-03T17:14:00Z",
      }),
    );
    const usage = vi.fn(async () => ({ ...NO_PLAN_RATE_LIMITS }));

    await runTurn(usage);

    await vi.waitFor(() =>
      expect(quotaPayloads(notifications)).toContainEqual(
        expect.objectContaining({ rateLimitType: "seven_day", utilization: 0.26 }),
      ),
    );
    expect(usage).not.toHaveBeenCalled();
  });

  it("publishes nothing, and still does not ask the CLI, before kyomei's first reading", async () => {
    await fakeKyomei(delivered());
    const usage = vi.fn(async () => ({ ...NO_PLAN_RATE_LIMITS }));

    await runTurn(usage);
    // The publish is fired at the turn's end without being awaited by it.
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(usage).not.toHaveBeenCalled();
    expect(quotaPayloads(notifications)).toEqual([]);
  });

  it("keeps the CLI path for a folder kyomei does not deliver", async () => {
    await fakeKyomei({
      schemaVersion: 1,
      accounts: [{ number: 1, deliveries: ["/elsewhere/claude"] }],
    });
    const usage = vi.fn(async () => ({ ...NO_PLAN_RATE_LIMITS }));

    await runTurn(usage);

    await vi.waitFor(() => expect(usage).toHaveBeenCalledTimes(1));
  });

  it("never runs kyomei for a native login, whose credentials hold a refresh token", async () => {
    await badge({
      accessToken: "sk-ant-oat01-test",
      refreshToken: "sk-ant-ort01-test",
      expiresAt: 1,
    });
    // A kyomei that would claim the folder: it must not even be asked.
    await fakeKyomei(
      delivered({ windows: [{ name: "seven_day", percent: 99 }], readAt: "2026-12-03T17:14:00Z" }),
    );
    const usage = vi.fn(async () => ({ ...NO_PLAN_RATE_LIMITS }));

    await runTurn(usage);

    await vi.waitFor(() => expect(usage).toHaveBeenCalledTimes(1));
    expect(quotaPayloads(notifications)).not.toContainEqual(
      expect.objectContaining({ utilization: 0.99 }),
    );
  });
});
