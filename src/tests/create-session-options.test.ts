import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { RequestError, SessionNotification } from "@agentclientprotocol/sdk/unstable";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient, ClaudeAcpAgent as ClaudeAcpAgentType } from "../acp-agent.js";
import { startupFailure } from "./helpers.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

let capturedOptions: Options | undefined;
/** The queries the SDK started, each one a Claude Code process (upstream #1860). */
let queryStarts: number;
let contextUsageResult: (() => Promise<{ rawMaxTokens: number; model?: string }>) | undefined;
let contextUsageCalls: Array<{ detail?: "summary" | "full" } | undefined> = [];
let interruptImpl: (() => Promise<undefined>) | undefined;
/** Upstream #1508: when set, `initializationResult()` rejects with it. */
let initError: Error | undefined;
let closeSpy: ReturnType<typeof vi.fn<() => void>>;
vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { makeMockQuery, DEFAULT_CONTEXT_USAGE } = await import("./helpers.js");
  return {
    ...actual,
    query: (args: { prompt: unknown; options: Options }) => {
      capturedOptions = args.options;
      queryStarts++;
      return makeMockQuery({
        interrupt: () => (interruptImpl ? interruptImpl() : Promise.resolve(undefined)),
        close: () => closeSpy(),
        initializationResult: async () => {
          if (initError) throw initError;
          return {
            models: [
              {
                value: "claude-sonnet-4-6",
                displayName: "Claude Sonnet",
                description: "Fast",
                supportsAutoMode: true,
              },
            ],
          };
        },
        getContextUsage: (opts?: { detail?: "summary" | "full" }) => {
          contextUsageCalls.push(opts);
          return contextUsageResult ? contextUsageResult() : Promise.resolve(DEFAULT_CONTEXT_USAGE);
        },
      });
    },
  };
});

vi.mock("../tools.js", async () => {
  const actual = await vi.importActual<typeof import("../tools.js")>("../tools.js");
  return {
    ...actual,
    registerHookCallback: vi.fn(),
  };
});

describe("createSession options merging", () => {
  let agent: ClaudeAcpAgentType;
  let ClaudeAcpAgent: typeof ClaudeAcpAgentType;

  function createMockClient(): AcpClient {
    return {
      sessionUpdate: async (_notification: SessionNotification) => {},
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
      readTextFile: async () => ({ content: "" }),
      writeTextFile: async () => ({}),
    } as unknown as AcpClient;
  }

  beforeEach(async () => {
    capturedOptions = undefined;
    queryStarts = 0;
    contextUsageResult = undefined;
    contextUsageCalls = [];
    interruptImpl = undefined;
    initError = undefined;
    closeSpy = vi.fn<() => void>();

    vi.resetModules();
    const acpAgent = await import("../acp-agent.js");
    ClaudeAcpAgent = acpAgent.ClaudeAcpAgent;

    agent = new ClaudeAcpAgent(createMockClient());
  });

  it("merges user-provided disallowedTools with ACP internal list", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            disallowedTools: ["WebSearch", "WebFetch"],
          },
        },
      },
    });

    // User-provided tools should be present
    expect(capturedOptions!.disallowedTools).toContain("WebSearch");
    expect(capturedOptions!.disallowedTools).toContain("WebFetch");
    // ACP's internal disallowed tool should also be present
    expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
  });

  // Claude Code pauses until a hook answers, for up to 10 minutes (upstream #1944).
  it.each([
    ["TaskCreated", { task_id: "1", task_subject: "Write tests" }, "plan"],
    ["PostToolUse", { tool_name: "EnterPlanMode" }, "current_mode_update"],
  ] as const)(
    "answers a %s hook while the client does not read its update",
    async (event, input, sessionUpdate) => {
      const client = createMockClient();
      const { sessionId } = await new ClaudeAcpAgent(client).newSession({
        cwd: process.cwd(),
        mcpServers: [],
      });
      const unread = vi.spyOn(client, "sessionUpdate").mockReturnValue(new Promise(() => {}));

      await capturedOptions!.hooks![event]!.at(-1)!.hooks.at(-1)!(
        { hook_event_name: event, ...input } as any,
        undefined,
        { signal: new AbortController().signal },
      );

      expect(unread).toHaveBeenCalledWith({
        sessionId,
        update: expect.objectContaining({ sessionUpdate }),
      });
    },
  );

  it("works when user provides no disallowedTools", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
    });

    expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
  });

  it("works when user provides empty disallowedTools", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            disallowedTools: [],
          },
        },
      },
    });

    expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
  });

  it("sets tools to empty array when disableBuiltInTools is true", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        disableBuiltInTools: true,
        claudeCode: {
          options: {
            disallowedTools: ["CustomTool"],
          },
        },
      },
    });

    // disableBuiltInTools removes all built-in tools from context
    expect(capturedOptions!.tools).toEqual([]);
    // User-provided and ACP disallowedTools still apply
    expect(capturedOptions!.disallowedTools).toContain("CustomTool");
    expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
  });

  it("merges user-provided hooks with ACP hooks", async () => {
    const userPreToolUseHook = { hooks: [{ command: "echo pre" }] };

    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            hooks: {
              PreToolUse: [userPreToolUseHook],
              PostToolUse: [{ hooks: [{ command: "echo user-post" }] }],
            },
          },
        },
      },
    });

    // User's PreToolUse hooks should be preserved, first; story 016's grant
    // hook is appended last.
    const preToolUse = capturedOptions!.hooks?.PreToolUse;
    expect(preToolUse?.[0]).toBe(userPreToolUseHook);
    expect(preToolUse).toHaveLength(2);
    expect(preToolUse?.at(-1)?.hooks).toHaveLength(1);
    // PostToolUse should contain both user and ACP hooks
    expect(capturedOptions!.hooks?.PostToolUse).toHaveLength(2);
  });

  it("inherits HOME and PATH from process.env when no env is provided", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
    });

    expect(capturedOptions?.env?.HOME).toBe(process.env.HOME);
    expect(capturedOptions?.env?.PATH).toBe(process.env.PATH);
  });

  it("merges user-provided env vars on top of process.env", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            env: {
              CUSTOM_VAR: "custom-value",
            },
          },
        },
      },
    });

    expect(capturedOptions?.env?.HOME).toBe(process.env.HOME);
    expect(capturedOptions?.env?.PATH).toBe(process.env.PATH);
    expect(capturedOptions?.env?.CUSTOM_VAR).toBe("custom-value");
  });

  it("allows user-provided env vars to override process.env entries", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            env: {
              HOME: "/custom/home",
            },
          },
        },
      },
    });

    expect(capturedOptions?.env?.HOME).toBe("/custom/home");
  });

  it("defaults tools to claude_code preset when not provided", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
    });

    expect(capturedOptions!.tools).toEqual({ type: "preset", preset: "claude_code" });
  });

  it("passes through user-provided tools string array", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            tools: ["Read", "Glob"],
          },
        },
      },
    });

    expect(capturedOptions!.tools).toEqual(["Read", "Glob"]);
  });

  it("explicit tools array takes precedence over disableBuiltInTools", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        disableBuiltInTools: true,
        claudeCode: {
          options: {
            tools: ["Read", "Glob"],
          },
        },
      },
    });

    expect(capturedOptions!.tools).toEqual(["Read", "Glob"]);
  });

  it("passes through empty tools array to disable all built-in tools", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [],
      _meta: {
        claudeCode: {
          options: {
            tools: [],
          },
        },
      },
    });

    expect(capturedOptions!.tools).toEqual([]);
  });

  describe("subagent transcript forwarding", () => {
    it("keeps the legacy default when neither the client nor caller opts in", async () => {
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.forwardSubagentText).toBe(false);
    });

    it("preserves the pre-existing caller-provided SDK option", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { claudeCode: { options: { forwardSubagentText: true } } },
      });

      expect(capturedOptions!.forwardSubagentText).toBe(true);
    });

    it("enables SDK forwarding when the ACP client advertises support", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { _meta: { "subagent-transcript": true } },
      });
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { claudeCode: { options: { forwardSubagentText: false } } },
      });

      expect(capturedOptions!.forwardSubagentText).toBe(true);
    });
  });

  describe("systemPrompt via _meta", () => {
    it("defaults to the claude_code preset when not provided", async () => {
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
      });
    });

    it("replaces the preset when a string is provided", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { systemPrompt: "custom prompt" },
      });

      expect(capturedOptions!.systemPrompt).toBe("custom prompt");
    });

    it("forwards append", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { systemPrompt: { append: "extra instructions" } },
      });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
        append: "extra instructions",
      });
    });

    it("forwards excludeDynamicSections", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { systemPrompt: { excludeDynamicSections: true } },
      });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
        excludeDynamicSections: true,
      });
    });

    it("forwards append and excludeDynamicSections together", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: {
          systemPrompt: {
            append: "extra instructions",
            excludeDynamicSections: true,
          },
        },
      });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
        append: "extra instructions",
        excludeDynamicSections: true,
      });
    });

    it("ignores caller-provided type/preset overrides", async () => {
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: {
          systemPrompt: {
            type: "something-else",
            preset: "other-preset",
            append: "extra",
          },
        },
      });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
        append: "extra",
      });
    });
  });

  describe("CLAUDE_MODEL_CONFIG", () => {
    let originalModelConfig: string | undefined;

    beforeEach(() => {
      originalModelConfig = process.env.CLAUDE_MODEL_CONFIG;
      delete process.env.CLAUDE_MODEL_CONFIG;
    });

    afterEach(() => {
      if (originalModelConfig !== undefined) {
        process.env.CLAUDE_MODEL_CONFIG = originalModelConfig;
      } else {
        delete process.env.CLAUDE_MODEL_CONFIG;
      }
    });

    it("passes modelOverrides as settings", async () => {
      process.env.CLAUDE_MODEL_CONFIG = JSON.stringify({
        modelOverrides: { "claude-opus-4-6": "us.anthropic.claude-opus-4-6-v1" },
      });

      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.settings).toEqual({
        modelOverrides: { "claude-opus-4-6": "us.anthropic.claude-opus-4-6-v1" },
      });
    });

    it("passes availableModels as settings", async () => {
      process.env.CLAUDE_MODEL_CONFIG = JSON.stringify({
        availableModels: ["opus", "sonnet"],
      });

      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.settings).toEqual({
        availableModels: ["opus", "sonnet"],
      });
    });

    it("passes both modelOverrides and availableModels", async () => {
      process.env.CLAUDE_MODEL_CONFIG = JSON.stringify({
        modelOverrides: { "claude-opus-4-6": "us.anthropic.claude-opus-4-6-v1" },
        availableModels: ["opus"],
      });

      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.settings).toEqual({
        modelOverrides: { "claude-opus-4-6": "us.anthropic.claude-opus-4-6-v1" },
        availableModels: ["opus"],
      });
    });

    it("does not add settings when env var is not set", async () => {
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.settings).toBeUndefined();
    });

    it("ignores env var when _meta provides settings", async () => {
      process.env.CLAUDE_MODEL_CONFIG = JSON.stringify({
        modelOverrides: { "claude-opus-4-6": "us.anthropic.claude-opus-4-6-v1" },
      });

      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: {
          claudeCode: {
            options: {
              settings: {
                model: "claude-sonnet-4-6",
                modelOverrides: { "claude-opus-4-6": "meta-value" },
              },
            },
          },
        },
      });

      // _meta settings take precedence; env var is ignored entirely
      expect(capturedOptions!.settings).toEqual({
        model: "claude-sonnet-4-6",
        modelOverrides: { "claude-opus-4-6": "meta-value" },
      });
    });

    it("throws on invalid JSON", async () => {
      process.env.CLAUDE_MODEL_CONFIG = "not-json";

      await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).rejects.toThrow();
    });
  });

  it("merges user-provided mcpServers with ACP mcpServers", async () => {
    await agent.newSession({
      cwd: process.cwd(),
      mcpServers: [
        {
          name: "acp-server",
          command: "node",
          args: ["acp-server.js"],
          env: [],
        },
      ],
      _meta: {
        claudeCode: {
          options: {
            mcpServers: {
              "user-server": {
                type: "stdio",
                command: "node",
                args: ["server.js"],
              },
            },
          },
        },
      },
    });

    // User-provided MCP server should be present
    expect(capturedOptions!.mcpServers).toHaveProperty("user-server");
    // ACP-provided MCP server should also be present
    expect(capturedOptions!.mcpServers).toHaveProperty("acp-server");
  });

  describe("thinking config from MAX_THINKING_TOKENS", () => {
    let originalMaxThinking: string | undefined;

    beforeEach(() => {
      originalMaxThinking = process.env.MAX_THINKING_TOKENS;
      delete process.env.MAX_THINKING_TOKENS;
    });

    afterEach(() => {
      if (originalMaxThinking !== undefined) {
        process.env.MAX_THINKING_TOKENS = originalMaxThinking;
      } else {
        delete process.env.MAX_THINKING_TOKENS;
      }
    });

    it("leaves thinking unset (SDK default) when env var is absent", async () => {
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      expect(capturedOptions!.thinking).toBeUndefined();
      // The deprecated option must not be set either.
      expect(capturedOptions!.maxThinkingTokens).toBeUndefined();
    });

    it("maps 0 to disabled thinking", async () => {
      process.env.MAX_THINKING_TOKENS = "0";
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      expect(capturedOptions!.thinking).toEqual({ type: "disabled" });
    });

    it("maps a positive value to a fixed thinking budget", async () => {
      process.env.MAX_THINKING_TOKENS = "12000";
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      expect(capturedOptions!.thinking).toEqual({ type: "enabled", budgetTokens: 12000 });
    });

    it("ignores a non-numeric value", async () => {
      process.env.MAX_THINKING_TOKENS = "lots";
      // The bad value is deliberate — capture the agent's warning instead of
      // letting it hit the console.
      const errorSpy = vi.fn();
      (agent as any).logger = { log: () => {}, error: errorSpy };
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      expect(capturedOptions!.thinking).toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("MAX_THINKING_TOKENS"));
    });

    it("lets a user-provided thinking option override the env default", async () => {
      process.env.MAX_THINKING_TOKENS = "12000";
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: {
          claudeCode: {
            options: {
              thinking: { type: "adaptive" },
            },
          },
        },
      });
      expect(capturedOptions!.thinking).toEqual({ type: "adaptive" });
    });
  });

  describe("cwd validation", () => {
    it("rejects a relative cwd with invalidParams", async () => {
      await expect(
        agent.newSession({ cwd: "relative/path", mcpServers: [] }),
      ).rejects.toMatchObject({ code: RequestError.invalidParams().code });
    });

    it("rejects a non-existent cwd with invalidParams", async () => {
      const missing = path.join(os.tmpdir(), "claude-acp-does-not-exist-xyz");
      await expect(agent.newSession({ cwd: missing, mcpServers: [] })).rejects.toMatchObject({
        code: RequestError.invalidParams().code,
      });
    });

    it("rejects a cwd that points at a file with invalidParams", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-acp-cwd-is-a-file-"));
      const file = path.join(dir, "not-a-directory.txt");
      fs.writeFileSync(file, "not a directory");
      try {
        await expect(agent.newSession({ cwd: file, mcpServers: [] })).rejects.toMatchObject({
          code: RequestError.invalidParams().code,
        });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("accepts an existing absolute directory", async () => {
      await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).resolves.toBeDefined();
    });
  });

  describe("startup failures", () => {
    it("asks Claude Code to report why it could not start", async () => {
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      expect(capturedOptions?.env?.CLAUDE_CODE_STARTUP_FAILURE_RESULTS).toBe("1");
    });

    it.each([
      ["proxy_invalid", RequestError.internalError().code, "Internal error"],
      ["gateway_signin_required", RequestError.authRequired().code, "Authentication required"],
      ["org_pin_mismatch", RequestError.authRequired().code, "Authentication required"],
      ["org_config_refused", RequestError.authRequired().code, "Authentication required"],
      ["cwd_unavailable", RequestError.invalidParams().code, "Invalid params"],
    ])("rejects with %s as code %i", async (reason, code, prefix) => {
      initError = startupFailure(reason, "Fix the setting and restart Claude Code.");
      await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).rejects.toMatchObject({
        code,
        message: `${prefix}: Fix the setting and restart Claude Code.`,
        data: { startupFailureReason: reason },
      });
      expect(closeSpy).toHaveBeenCalled();
    });

    it("passes on an exit error that names no reason", async () => {
      initError = new Error("Claude Code process exited with code 1. stderr: boom");
      await expect(agent.newSession({ cwd: process.cwd(), mcpServers: [] })).rejects.toBe(
        initError,
      );
    });
  });

  describe("question routing (§6.43)", () => {
    const formClient = { protocolVersion: 1, clientCapabilities: { elicitation: { form: {} } } };

    it("appends the rule after the client's append when forms are supported", async () => {
      const { QUESTION_ROUTING_PROMPT } = await import("../question-routing.js");
      await agent.initialize(formClient);
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { systemPrompt: { append: "extra instructions" } },
      });

      expect(capturedOptions!.systemPrompt).toEqual({
        type: "preset",
        preset: "claude_code",
        append: `extra instructions\n\n${QUESTION_ROUTING_PROMPT}`,
      });
    });

    it("leaves the preset alone when the session opts out", async () => {
      await agent.initialize(formClient);
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { askQuestionsInCards: false },
      });

      expect(capturedOptions!.systemPrompt).toEqual({ type: "preset", preset: "claude_code" });
    });

    it("leaves the preset alone without form elicitation", async () => {
      await agent.initialize({ protocolVersion: 1, clientCapabilities: {} });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.systemPrompt).toEqual({ type: "preset", preset: "claude_code" });
    });
  });

  describe("elicitation", () => {
    it("keeps AskUserQuestion disabled and omits callbacks without elicitation capability", async () => {
      await agent.initialize({ protocolVersion: 1, clientCapabilities: {} });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
      expect(capturedOptions!.onElicitation).toBeUndefined();
    });

    it("enables AskUserQuestion and wires the elicitation callback when form is supported", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.disallowedTools).not.toContain("AskUserQuestion");
      expect(typeof capturedOptions!.onElicitation).toBe("function");
    });

    it("wires callbacks for url-only elicitation but keeps AskUserQuestion disabled", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { url: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.disallowedTools).toContain("AskUserQuestion");
      expect(typeof capturedOptions!.onElicitation).toBe("function");
    });

    it("still merges user-provided disallowedTools when AskUserQuestion is enabled", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: { claudeCode: { options: { disallowedTools: ["WebSearch"] } } },
      });

      expect(capturedOptions!.disallowedTools).toContain("WebSearch");
      expect(capturedOptions!.disallowedTools).not.toContain("AskUserQuestion");
    });

    // Upstream #1465: MCP's `decline` means the user refused. A request the user never saw is
    // a `cancel` -- the client answered with an error, or did not advertise the mode.
    type OnElicitation = NonNullable<Options["onElicitation"]>;
    const signal = { signal: new AbortController().signal } as Parameters<OnElicitation>[1];

    it("answers an MCP form elicitation with cancel when the client rejects it", async () => {
      agent = new ClaudeAcpAgent({
        ...createMockClient(),
        createElicitation: async () => {
          throw RequestError.invalidParams(undefined, "Cannot render this form");
        },
      } as unknown as AcpClient);
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      const answer = await capturedOptions!.onElicitation!(
        {
          serverName: "linear",
          message: "Which team?",
          mode: "form",
          requestedSchema: { type: "object", properties: { team: { type: "string" } } },
        },
        signal,
      );
      expect(answer).toEqual({ action: "cancel" });
    });

    it("answers an MCP URL elicitation with cancel when the client supports only forms", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      const answer = await capturedOptions!.onElicitation!(
        {
          serverName: "linear",
          message: "Sign in",
          mode: "url",
          url: "https://linear.app/oauth",
          elicitationId: "e1",
        },
        signal,
      );
      expect(answer).toEqual({ action: "cancel" });
    });
  });

  describe("permission mode of a resumed session (upstream #1218)", () => {
    const SESSION = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    let configDir: string;

    function resumeWith(lastMode: string, opts: { permissionMode?: string } = {}) {
      configDir = fs.mkdtempSync(path.join(os.tmpdir(), "resume-mode-"));
      const dir = path.join(configDir, "projects", "-tmp");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, `${SESSION}.jsonl`),
        JSON.stringify({
          type: "user",
          origin: { kind: "human" },
          permissionMode: lastMode,
          message: { role: "user", content: "hi" },
        }) + "\n",
      );
      return (
        agent as unknown as {
          createSession: (params: object, opts: object) => Promise<unknown>;
        }
      ).createSession(
        {
          cwd: process.cwd(),
          mcpServers: [],
          _meta: { claudeCode: { options: { env: { CLAUDE_CONFIG_DIR: configDir } } } },
        },
        { resume: SESSION, ...opts },
      );
    }

    afterEach(() => {
      fs.rmSync(configDir, { recursive: true, force: true });
    });

    it("starts the resumed query in the transcript's last mode", async () => {
      await resumeWith("acceptEdits");
      expect(capturedOptions?.permissionMode).toBe("acceptEdits");
    });

    it("falls back to the settings default for a mode it cannot offer", async () => {
      await resumeWith("no-such-mode");
      expect(capturedOptions?.permissionMode).toBe("default");
    });

    it("lets an explicit mode win over the transcript", async () => {
      await resumeWith("acceptEdits", { permissionMode: "plan" });
      expect(capturedOptions?.permissionMode).toBe("plan");
    });
  });

  describe("session/close right after session/new (upstream #1216)", () => {
    it("answers at once and closes the query", async () => {
      const { sessionId } = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      await agent.closeSession({ sessionId });

      expect(closeSpy).toHaveBeenCalledOnce();
      expect((agent as unknown as { sessions: Record<string, unknown> }).sessions[sessionId]).toBe(
        undefined,
      );
    });

    it("does not wait for an interrupt queued behind the background getContextUsage", async () => {
      // SDK control requests are serialized. On a fresh session the background
      // getContextUsage is still in flight, so a real CLI answers an interrupt
      // only after it -- measured 0.7-1.1 s per close on plus 0.23.2 -- and an
      // interrupt that never answers would hang the close: Zeo waits for
      // session/close with no timeout.
      contextUsageResult = () => new Promise<never>(() => {});
      interruptImpl = () => new Promise<never>(() => {});
      const { sessionId } = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      const closed = await Promise.race([
        agent.closeSession({ sessionId }).then(() => "closed"),
        new Promise((resolve) => setTimeout(() => resolve("timed out"), 500)),
      ]);

      expect(closed).toBe("closed");
      expect(closeSpy).toHaveBeenCalledOnce();
    });
  });

  describe("requests of one session that overlap (upstream #1860)", () => {
    const params = { sessionId: "lifecycle-probe", cwd: process.cwd(), mcpServers: [] };

    it.each(["loadSession", "resumeSession"] as const)(
      "starts one Claude Code process for two %s calls in the same tick",
      async (open) => {
        await Promise.all([agent[open](params), agent[open](params)]);

        expect(queryStarts).toBe(1);
      },
    );

    it.each(["closeSession", "deleteSession"] as const)(
      "%s ends the session that a running load starts",
      async (end) => {
        const loading = agent.loadSession(params);

        await Promise.all([loading, agent[end]({ sessionId: params.sessionId })]);

        expect(closeSpy).toHaveBeenCalledOnce();
        expect((agent as unknown as { sessions: object }).sessions).toEqual({});
      },
    );

    it("reuses a live session that a session/new resumes", async () => {
      const cwd = process.cwd();
      const { sessionId } = await agent.newSession({ cwd, mcpServers: [] });

      const response = await agent.newSession({
        cwd,
        mcpServers: [],
        _meta: { claudeCode: { options: { resume: sessionId } } },
      });

      expect(response.sessionId).toBe(sessionId);
      expect(queryStarts).toBe(1);
    });
  });

  it("closes the query of a session start that ends after dispose, and registers no session", async () => {
    const starting = agent.newSession({ cwd: process.cwd(), mcpServers: [] });

    await agent.dispose();

    await expect(starting).rejects.toThrow("session has ended");
    expect(closeSpy).toHaveBeenCalledOnce();
    expect((agent as unknown as { sessions: object }).sessions).toEqual({});
  });

  describe("context window seeding", () => {
    function sessionFor(sessionId: string) {
      return (agent as unknown as { sessions: Record<string, any> }).sessions[sessionId];
    }

    it("does not wait for getContextUsage during session creation", async () => {
      // SDK control requests are serialized and getContextUsage used to stall
      // until the first prompt turn, so session/new only kicks it off —
      // awaiting it inline is what regressed session/new latency in 0.59.0.
      const ctxSpy = vi.fn(() => new Promise<never>(() => {}));
      contextUsageResult = ctxSpy;

      const response = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(ctxSpy).toHaveBeenCalledOnce();
      expect(sessionFor(response.sessionId).contextWindowSize).toBe(1_000_000);
      expect(sessionFor(response.sessionId).contextWindowAuthoritative).toBe(false);
    });

    it("replaces the default window from getContextUsage in the background", async () => {
      // Nothing is cached for the mock model, so the seed is the default until
      // the background getContextUsage answers.
      contextUsageResult = async () => ({ rawMaxTokens: 967000 });

      const response = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      await vi.waitFor(() => expect(sessionFor(response.sessionId).contextWindowSize).toBe(967000));
      expect(sessionFor(response.sessionId).contextWindowAuthoritative).toBe(true);
    });

    it("asks for the summary context usage so the CLI sends no count_tokens requests", async () => {
      // Parity item 97 (upstream #1258): the default `full` detail counts each
      // context category with its own messages/count_tokens request, while
      // only `rawMaxTokens` is needed here.
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      await vi.waitFor(() => expect(contextUsageCalls).toEqual([{ detail: "summary" }]));
    });

    it("keeps the default window when getContextUsage reports a non-positive size", async () => {
      const ctxSpy = vi.fn(async () => ({ rawMaxTokens: 0 }));
      contextUsageResult = ctxSpy;

      const response = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      await vi.waitFor(() => expect(ctxSpy).toHaveBeenCalled());
      await new Promise((resolve) => setImmediate(resolve));

      expect(sessionFor(response.sessionId).contextWindowSize).toBe(1_000_000);
      expect(sessionFor(response.sessionId).contextWindowAuthoritative).toBe(false);
    });

    it("session/load seeds the window from the resumed session's getContextUsage report", async () => {
      // Resumed sessions get getContextUsage serviced pre-turn (issue #845 uses
      // it to restore the live model), and the same response carries the
      // authoritative window (`rawMaxTokens`). After a process restart the
      // module cache is empty and text inference misses natively-1M aliases, so
      // discarding this in-hand value would replay the issue-#596 flicker on
      // every reload — the flagship scenario. 888_000 can only come from the
      // report: inference on the mock model yields null → 200_000 default.
      contextUsageResult = async () => ({ rawMaxTokens: 888_000, model: "claude-sonnet-4-6" });

      await (
        agent as unknown as {
          createSession: (params: object, opts: { resume?: string }) => Promise<unknown>;
        }
      ).createSession({ cwd: process.cwd(), mcpServers: [] }, { resume: "resumed-window-probe" });

      const session = sessionFor("resumed-window-probe");
      expect(session.contextWindowSize).toBe(888_000);
      expect(session.contextWindowAuthoritative).toBe(true);
    });

    it("scopes providerCacheKey by per-session env routing", async () => {
      // The context-window cache key must distinguish backends exactly as the
      // CLI will see them: a session routed to a proxy via _meta env shares a
      // model id spelling with default-routed sessions but not a context lane,
      // so it must land in its own cache bucket (and two default-routed
      // sessions must share one).
      const r1 = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      const r2 = await agent.newSession({
        cwd: process.cwd(),
        mcpServers: [],
        _meta: {
          claudeCode: {
            options: { env: { ANTHROPIC_BASE_URL: "https://window-probe-proxy.example" } },
          },
        },
      });
      const r3 = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(sessionFor(r2.sessionId).providerCacheKey).not.toBe(
        sessionFor(r1.sessionId).providerCacheKey,
      );
      expect(sessionFor(r3.sessionId).providerCacheKey).toBe(
        sessionFor(r1.sessionId).providerCacheKey,
      );
    });

    it("scopes providerCacheKey by provider headers: same endpoint, different headers → different buckets", async () => {
      // Two providers/set configs sharing apiType+baseUrl but differing in
      // headers (e.g. an `anthropic-beta: context-1m-…` routing header) can
      // serve different context lanes for the same model id, so they must not
      // share a window-cache bucket.
      await agent.unstable_setProvider({
        providerId: "main",
        apiType: "anthropic",
        baseUrl: "https://gw.example",
        headers: {},
      });
      const plain = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      const plainProviderCacheKey = sessionFor(plain.sessionId).providerCacheKey;

      await agent.unstable_setProvider({
        providerId: "main",
        apiType: "anthropic",
        baseUrl: "https://gw.example",
        headers: { "anthropic-beta": "context-1m-2025-08-07" },
      });
      const beta = await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(sessionFor(beta.sessionId).providerCacheKey).not.toBe(plainProviderCacheKey);
    });
  });

  describe("refusal fallback dialog", () => {
    it("declares the dialog kind and callback when the client supports form elicitation", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      expect(capturedOptions!.supportedDialogKinds).toEqual(["refusal_fallback_prompt"]);
      expect(typeof capturedOptions!.onUserDialog).toBe("function");
    });

    it("omits the dialog wiring without form elicitation support (url-only included)", async () => {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { url: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });

      // The CLI fails closed on the undeclared kind, so the flow degrades to
      // the classic refusal error instead of parking a dialog we can't render.
      expect(capturedOptions!.supportedDialogKinds).toBeUndefined();
      expect(capturedOptions!.onUserDialog).toBeUndefined();
    });

    /** Wire the session up with form support and return the captured dialog
     *  callback plus a mock the test can point the elicitation response at. */
    async function setupDialog() {
      await agent.initialize({
        protocolVersion: 1,
        clientCapabilities: { elicitation: { form: {} } },
      });
      await agent.newSession({ cwd: process.cwd(), mcpServers: [] });
      const createElicitation = vi.fn();
      (
        agent as unknown as { client: { unstable_createElicitation: unknown } }
      ).client.unstable_createElicitation = createElicitation;
      return { onUserDialog: capturedOptions!.onUserDialog!, createElicitation };
    }

    // `requestId` is part of the options the SDK hands OnUserDialog and
    // OnElicitation: it carries the control_request envelope's id, which a
    // response sent out-of-band has to echo. It became a required field of
    // both callback types in claude-agent-sdk 0.3.232.
    //
    // Supplying it from a helper rather than at each call site keeps this
    // compiling against both SDKs: TypeScript only rejects surplus properties
    // on an object literal passed directly, so the older signature — which has
    // no `requestId` — accepts this return value unchanged.
    const signal = () => ({ signal: new AbortController().signal, requestId: "1" });

    it("renders the prompt as a form elicitation and maps the retry choice", async () => {
      const { onUserDialog, createElicitation } = await setupDialog();
      createElicitation.mockResolvedValue({
        action: "accept",
        content: { choice: "retry_fallback" },
      });

      const result = await onUserDialog(
        {
          dialogKind: "refusal_fallback_prompt",
          payload: {
            originalModel: "claude-fable-5",
            fallbackModel: "claude-opus-4-8",
            apiRefusalCategory: "cyber",
          },
        },
        signal(),
      );

      expect(result).toEqual({ behavior: "completed", result: "retry_fallback" });
      const request = createElicitation.mock.calls[0][0];
      expect(request.mode).toBe("form");
      expect(request.message).toContain("claude-fable-5");
      expect(request.message).toContain("claude-opus-4-8");
    });

    it("completes with cancelled when the user keeps the refusal", async () => {
      const { onUserDialog, createElicitation } = await setupDialog();
      createElicitation.mockResolvedValue({ action: "cancel" });

      const result = await onUserDialog(
        {
          dialogKind: "refusal_fallback_prompt",
          payload: { originalModel: "a", fallbackModel: "b" },
        },
        signal(),
      );

      expect(result).toEqual({ behavior: "completed", result: "cancelled" });
    });

    it("cancels unrecognized dialog kinds without presenting anything", async () => {
      const { onUserDialog, createElicitation } = await setupDialog();

      const result = await onUserDialog(
        { dialogKind: "some_future_dialog", payload: {} },
        signal(),
      );

      expect(result).toEqual({ behavior: "cancelled" });
      expect(createElicitation).not.toHaveBeenCalled();
    });

    it("cancels on a malformed payload without presenting anything", async () => {
      const { onUserDialog, createElicitation } = await setupDialog();
      // The malformed payload is deliberate — capture the agent's warning
      // instead of letting it hit the console.
      const errorSpy = vi.fn();
      (agent as any).logger = { log: () => {}, error: errorSpy };

      const result = await onUserDialog(
        { dialogKind: "refusal_fallback_prompt", payload: { fallbackModel: 42 } },
        signal(),
      );

      expect(result).toEqual({ behavior: "cancelled" });
      expect(createElicitation).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("unexpected shape"));
    });

    it("cancels when the elicitation request fails", async () => {
      const { onUserDialog, createElicitation } = await setupDialog();
      createElicitation.mockRejectedValue(new Error("client exploded"));
      // The client failure is deliberate — capture the agent's warning
      // instead of letting it hit the console.
      const errorSpy = vi.fn();
      (agent as any).logger = { log: () => {}, error: errorSpy };

      const result = await onUserDialog(
        {
          dialogKind: "refusal_fallback_prompt",
          payload: { originalModel: "a", fallbackModel: "b" },
        },
        signal(),
      );

      expect(result).toEqual({ behavior: "cancelled" });
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("client exploded"));
    });
  });
});
