// Tests for parity round 27, item 245: upstream #1784 (a `success` result whose error flag only
// reports actions auto mode could not check does not fail the turn) and #1814 (such actions are
// asked about instead of refused, unless the client turns the option off).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Options, SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { isFailedResult } from "../result-failure.js";

let capturedOptions: Options | undefined;
vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { makeMockQuery } = await import("./helpers.js");
  return {
    ...actual,
    query: (args: { prompt: unknown; options: Options }) => {
      capturedOptions = args.options;
      return makeMockQuery({
        initializationResult: async () => ({
          models: [
            {
              value: "claude-sonnet-4-6",
              displayName: "Sonnet",
              description: "d",
              supportsAutoMode: true,
            },
          ],
        }),
      });
    },
  };
});

vi.mock("../tools.js", async () => {
  const actual = await vi.importActual<typeof import("../tools.js")>("../tools.js");
  return { ...actual, registerHookCallback: vi.fn() };
});

/** The frame Claude Code 2.1.337 sends for a turn in which auto mode refused an unchecked action. */
function uncheckedResult(overrides: Record<string, unknown> = {}): SDKResultMessage {
  return {
    type: "result",
    subtype: "success",
    is_error: true,
    terminal_reason: "completed",
    result: "Claude's last text",
    permission_denials: [
      {
        tool_name: "Bash",
        tool_use_id: "t1",
        tool_input: {},
        auto_mode_unchecked: "no_check_in_session",
      },
    ],
    ...overrides,
  } as unknown as SDKResultMessage;
}

describe("isFailedResult", () => {
  it("does not fail a completed success whose flag only reports an unchecked action", () => {
    expect(isFailedResult(uncheckedResult())).toBe(false);
  });

  it("fails it when an API error ended the turn", () => {
    expect(isFailedResult(uncheckedResult({ terminal_reason: "api_error" }))).toBe(true);
  });

  it("fails an ordinary error with no unchecked denial", () => {
    expect(
      isFailedResult(
        uncheckedResult({
          permission_denials: [{ tool_name: "Bash", tool_use_id: "t1", tool_input: {} }],
        }),
      ),
    ).toBe(true);
  });

  it("never fails a result without the error flag", () => {
    expect(isFailedResult(uncheckedResult({ is_error: false, permission_denials: [] }))).toBe(
      false,
    );
  });
});

describe("askWhenAutoModeCannotCheck", () => {
  let agent: ClaudeAcpAgentType;

  beforeEach(async () => {
    capturedOptions = undefined;
    vi.resetModules();
    const acp = await import("../acp-agent.js");
    agent = new acp.ClaudeAcpAgent({ sessionUpdate: async () => {} } as unknown as AcpClient);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is on for a new session", async () => {
    await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
    expect(capturedOptions?.askWhenAutoModeCannotCheck).toBe(true);
  });

  it("a client that answers by itself turns it off", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: { claudeCode: { options: { askWhenAutoModeCannotCheck: false } } },
    });
    expect(capturedOptions?.askWhenAutoModeCannotCheck).toBe(false);
  });
});
