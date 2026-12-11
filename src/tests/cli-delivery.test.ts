// Tests for MCP server and settings delivery to the Claude CLI (upstream #1647, #1669).
//
// With the SDK default ('argv') a client MCP server's `env`/`headers` and the session's settings
// sit on the CLI's command line, readable by other users of the machine. The bundled CLI takes
// them over stdin ('initialize'), and since upstream #1741 so does a CLI named by
// CLAUDE_CODE_EXECUTABLE (which must be 2.1.328+; an older one gets outdatedCliError's message).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { cliDelivery, outdatedCliError } from "../cli-delivery.js";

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

describe("cliDelivery", () => {
  it("sends both over stdin for the bundled CLI", () => {
    expect(cliDelivery(undefined)).toEqual({
      mcpServersDelivery: "initialize",
      settingsDelivery: "initialize",
    });
  });

  it.each([["settings"], ["sdk-url"], ["sdk-url=ws://x"]])(
    "keeps settings on argv when the client's extraArgs carry %s",
    (name) => {
      expect(cliDelivery({ [name]: "x" })).toEqual({
        mcpServersDelivery: "initialize",
        settingsDelivery: "argv",
      });
    },
  );
});

describe("session options carry the delivery", () => {
  let acp: typeof import("../acp-agent.js");
  let agent: ClaudeAcpAgentType;

  beforeEach(async () => {
    capturedOptions = undefined;
    vi.resetModules();
    delete process.env.CLAUDE_CODE_EXECUTABLE;
    acp = await import("../acp-agent.js");
    agent = new acp.ClaudeAcpAgent({ sessionUpdate: async () => {} } as unknown as AcpClient);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("a new session sends MCP servers and settings over stdin", async () => {
    await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
    expect(capturedOptions).toMatchObject({
      mcpServersDelivery: "initialize",
      settingsDelivery: "initialize",
    });
  });

  it("a client's own delivery option wins", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: { claudeCode: { options: { mcpServersDelivery: "argv" } } },
    });
    expect(capturedOptions?.mcpServersDelivery).toBe("argv");
  });
});

describe("outdatedCliError", () => {
  const env = { CLAUDE_CODE_EXECUTABLE: "/opt/claude" };
  it.each([
    "Claude Code process exited with code 1. stderr: error: Claude Code is too old to read MCP servers from the initialize request",
    "Claude Code process exited with code 1. stderr: error: unknown option '--initialize-fields=settings'",
  ])("names CLAUDE_CODE_EXECUTABLE for %s", (message) => {
    const error = outdatedCliError(new Error(message), env);
    expect(error?.message).toContain("(/opt/claude) is too old");
    expect(error?.data).toEqual({ details: message });
  });

  it("leaves other failures, a bundled CLI and non-errors alone", () => {
    expect(outdatedCliError(new Error("exited with code 1"), env)).toBeUndefined();
    expect(
      outdatedCliError(new Error("unknown option '--initialize-fields=x'"), {}),
    ).toBeUndefined();
    expect(outdatedCliError("unknown option '--initialize-fields", env)).toBeUndefined();
  });
});
