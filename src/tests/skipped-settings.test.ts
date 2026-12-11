// Tests for parity round 27, item 245: upstream #1719. A settings file Claude Code skipped as
// invalid drops its permission rules, sandbox and hooks, so the session must not start.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Options, SDKSettingsParseError } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { readSkippedSettings, rejectSkippedSettings } from "../skipped-settings.js";

/** What CLI 2.1.341 answered for a settings.json holding `{ "permissions": { "deny": [ `. */
const MALFORMED: SDKSettingsParseError = {
  file: "/home/u/.claude/settings.json",
  path: "",
  message: "Invalid or malformed JSON",
} as SDKSettingsParseError;

let settingsErrors: SDKSettingsParseError[] | undefined;
let closed = 0;
vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { makeMockQuery } = await import("./helpers.js");
  return {
    ...actual,
    query: (_args: { prompt: unknown; options: Options }) =>
      makeMockQuery({
        initializationResult: async () => ({
          models: [{ value: "claude-sonnet-4-6", displayName: "Sonnet", description: "d" }],
        }),
        getSettings: async () => ({ applied: {}, errors: settingsErrors }),
        close: () => {
          closed += 1;
        },
      }),
  };
});

vi.mock("../tools.js", async () => {
  const actual = await vi.importActual<typeof import("../tools.js")>("../tools.js");
  return { ...actual, registerHookCallback: vi.fn() };
});

describe("readSkippedSettings", () => {
  it("returns the errors the CLI reported", async () => {
    const q = { getSettings: async () => ({ errors: [MALFORMED] }) };
    await expect(readSkippedSettings(q)).resolves.toEqual([MALFORMED]);
  });

  it("reads a missing method, a rejection or no errors field as none skipped", async () => {
    const onError = vi.fn();
    await expect(readSkippedSettings({})).resolves.toEqual([]);
    await expect(
      readSkippedSettings({ getSettings: async () => Promise.reject(new Error("x")) }, onError),
    ).resolves.toEqual([]);
    expect(onError).toHaveBeenCalledOnce();
    await expect(readSkippedSettings({ getSettings: async () => ({}) })).resolves.toEqual([]);
  });
});

describe("rejectSkippedSettings", () => {
  it("does nothing for an empty list", () => {
    expect(() => rejectSkippedSettings([])).not.toThrow();
  });

  it("names the file and the reason", () => {
    expect(() => rejectSkippedSettings([MALFORMED])).toThrow(
      "Claude Code skipped the invalid settings file /home/u/.claude/settings.json (Invalid or malformed JSON), so its permission rules",
    );
  });

  it("names the setting path when there is one", () => {
    const field = { ...MALFORMED, path: "permissions.deny", message: "Expected array" };
    expect(() => rejectSkippedSettings([field, MALFORMED])).toThrow(
      "(permissions.deny: Expected array); the invalid settings file",
    );
  });
});

describe("a session start with a skipped settings file", () => {
  let agent: ClaudeAcpAgentType;

  beforeEach(async () => {
    settingsErrors = undefined;
    closed = 0;
    vi.resetModules();
    const acp = await import("../acp-agent.js");
    agent = new acp.ClaudeAcpAgent({ sessionUpdate: async () => {} } as unknown as AcpClient);
  });

  it("is refused, and its query closed", async () => {
    settingsErrors = [MALFORMED];
    await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).rejects.toThrow(
      "Fix the file and start the session again.",
    );
    expect(closed).toBeGreaterThan(0);
  });

  it("starts when nothing was skipped", async () => {
    settingsErrors = [];
    await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).resolves.toHaveProperty(
      "sessionId",
    );
  });
});
