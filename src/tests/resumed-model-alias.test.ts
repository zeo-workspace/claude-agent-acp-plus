import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";

// Upstream #1548 (parity round 28, item 221): Claude Code lists Fable 5.1 as
// `fable` in a new session, but a session resumed on a transcript that last ran
// Fable 5.1 gets the same row as `claude-fable-5-1` and no `fable` row. A client
// that stores the option value (Zeo's 0036) then sees its saved `fable` vanish.
// The model list below is that resumed CLI's shape; the transcript and the
// `getContextUsage` report both name `claude-fable-5-1`. Nothing here is live.

const FABLE_MODEL = "claude-fable-5-1";

let sdkModels: unknown[] = [];
let setModelCalls: string[] = [];

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { makeMockQuery } = await import("./helpers.js");
  return {
    ...actual,
    getSessionMessages: async () => [
      { type: "user", message: { role: "user", content: "hi" } },
      {
        type: "assistant",
        message: {
          role: "assistant",
          model: FABLE_MODEL,
          content: [{ type: "text", text: "ok" }],
        },
      },
    ],
    query: (_args: { prompt: unknown; options: Options }) =>
      makeMockQuery({
        initializationResult: async () => ({ models: sdkModels }),
        getContextUsage: async () => ({
          totalTokens: 1_000,
          rawMaxTokens: 200_000,
          model: FABLE_MODEL,
        }),
        setModel: async (model: string) => {
          setModelCalls.push(model);
        },
      }),
  };
});

vi.mock("../tools.js", async () => {
  const actual = await vi.importActual<typeof import("../tools.js")>("../tools.js");
  return { ...actual, registerHookCallback: vi.fn() };
});

const row = (value: string, resolvedModel: string, displayName: string) => ({
  value,
  resolvedModel,
  displayName,
  description: "",
});

describe("a session resumed on Fable 5.1 (upstream #1548)", () => {
  let agent: ClaudeAcpAgentType;

  function createMockClient(): AcpClient {
    return {
      sessionUpdate: async () => {},
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
      readTextFile: async () => ({ content: "" }),
      writeTextFile: async () => ({}),
    } as unknown as AcpClient;
  }

  beforeEach(async () => {
    setModelCalls = [];
    vi.resetModules();
    const { ClaudeAcpAgent } = await import("../acp-agent.js");
    agent = new ClaudeAcpAgent(createMockClient());
    (agent as unknown as { logger: object }).logger = { log: () => {}, error: () => {} };
  }, 30_000);

  async function resume(): Promise<{
    configOptions: Array<{ id: string; currentValue: string; options: Array<{ value: string }> }>;
  }> {
    return (
      agent as unknown as {
        createSession: (params: object, opts: { resume?: string }) => Promise<never>;
      }
    ).createSession(
      { cwd: process.cwd(), mcpServers: [] },
      { resume: "aaaaaaaa-bbbb-cccc-dddd-000000000221" },
    );
  }

  it("offers Fable 5.1 as `fable` and keeps `fable` as the current value", async () => {
    sdkModels = [
      row("default", "claude-opus-5-5", "Default (recommended)"),
      row(FABLE_MODEL, FABLE_MODEL, "Fable 5.1"),
      row("claude-fable-5", "claude-fable-5", "Fable 5"),
    ];

    const response = await resume();

    const model = response.configOptions.find((option) => option.id === "model");
    expect(model?.currentValue).toBe("fable");
    expect(model?.options.map((option) => option.value)).toContain("fable");
    expect(model?.options.map((option) => option.value)).not.toContain(FABLE_MODEL);
    expect(setModelCalls).toEqual([]);
  });

  it("leaves the list alone when the CLI already lists a `fable` row", async () => {
    sdkModels = [
      row("default", "claude-opus-5-5", "Default (recommended)"),
      row("fable", FABLE_MODEL, "Fable 5.1"),
    ];

    const response = await resume();

    const model = response.configOptions.find((option) => option.id === "model");
    expect(model?.currentValue).toBe("fable");
    expect(model?.options.map((option) => option.value)).toEqual(["default", "fable"]);
  });
});
