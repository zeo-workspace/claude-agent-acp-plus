// Parity round 30, item 315 — one order for a session's model, as Claude Code's:
// the client's `model` option, ANTHROPIC_MODEL, the resumed transcript,
// `settings.model`, the default. Upstream #1904, #1751 and #1794.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient } from "../acp-agent.js";
import { modelToAlias } from "../model-order.js";

const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";
const FABLE = "claude-fable-5-1";
const row = (value: string, resolvedModel: string) => ({
  value,
  resolvedModel,
  displayName: value,
  description: "",
});
const ROWS = [row("default", OPUS), row("opus", OPUS), row("sonnet", SONNET), row("haiku", "h-5")];

/** What the scripted Claude Code holds. */
let cli: {
  rows: ReturnType<typeof row>[];
  /** The model of the stored conversation's last answer. */
  transcript?: string;
  /** The model it runs. */
  runs: string;
  setModel: string[];
  setModelFails?: boolean;
};

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { makeMockQuery } = await import("./helpers.js");
  return {
    ...actual,
    getSessionMessages: async () => [
      { type: "user", message: { role: "user", content: "hi" } },
      ...(cli.transcript
        ? [
            {
              type: "assistant",
              message: {
                role: "assistant",
                model: cli.transcript,
                content: [{ type: "text", text: "ok" }],
              },
            },
          ]
        : []),
    ],
    query: (_args: { options: Options }) =>
      makeMockQuery({
        initializationResult: async () => ({ models: cli.rows }),
        getSettings: async () => ({ applied: { model: cli.runs } }),
        getContextUsage: async () => ({
          totalTokens: 1_000,
          rawMaxTokens: 300_000,
          model: cli.runs,
        }),
        setModel: async (model: string) => {
          cli.setModel.push(model);
          if (cli.setModelFails) throw new Error("refused");
        },
      }),
  };
});

let configDir: string;

beforeEach(async () => {
  configDir = await fs.mkdtemp(path.join(os.tmpdir(), "model-order-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  vi.stubEnv("ANTHROPIC_MODEL", undefined);
  vi.resetModules();
  cli = { rows: ROWS, runs: OPUS, setModel: [] };
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(configDir, { recursive: true, force: true });
});

async function start(options: { resume?: boolean; client?: string; settings?: object }) {
  await fs.writeFile(path.join(configDir, "settings.json"), JSON.stringify(options.settings ?? {}));
  const { ClaudeAcpAgent } = await import("../acp-agent.js");
  const agent = new ClaudeAcpAgent({ sessionUpdate: async () => {} } as unknown as AcpClient, {
    log: () => {},
    error: () => {},
  });
  const params = {
    cwd: configDir,
    mcpServers: [],
    ...(options.client && { _meta: { claudeCode: { options: { model: options.client } } } }),
  };
  const sessionId = "aaaaaaaa-bbbb-4ccc-8ddd-000000000315";
  const response = options.resume
    ? await agent.resumeSession({ ...params, sessionId })
    : await agent.newSession(params);
  const model = response.configOptions?.find(({ id }) => id === "model") as unknown as {
    currentValue: string;
    options: { value: string }[];
  };
  const id = "sessionId" in response ? (response.sessionId as string) : sessionId;
  return {
    current: model.currentValue,
    offered: model.options.map(({ value }) => value),
    session: agent.sessions[id],
  };
}

describe("a reopened session (#1904)", () => {
  it("keeps the model it ran, whatever `settings.model` names now", async () => {
    Object.assign(cli, { transcript: SONNET, runs: SONNET });

    const { current, session } = await start({ resume: true, settings: { model: "haiku" } });

    expect(current).toBe("sonnet");
    expect(cli.setModel).toEqual([]);
    expect(session.contextUsedTokens).toBe(1_000);
    expect(session.contextWindowSize).toBe(300_000);
  });

  it("takes `settings.model` when its transcript names no model", async () => {
    const { current } = await start({ resume: true, settings: { model: "haiku" } });

    expect(current).toBe("haiku");
    expect(cli.setModel).toEqual(["haiku"]);
  });

  it("moves to ANTHROPIC_MODEL, and stays on its own when Claude Code refuses", async () => {
    Object.assign(cli, { transcript: SONNET, runs: SONNET });
    vi.stubEnv("ANTHROPIC_MODEL", "haiku");
    expect((await start({ resume: true })).current).toBe("haiku");

    vi.resetModules();
    cli.setModelFails = true;
    expect((await start({ resume: true })).current).toBe("sonnet");
    expect(cli.setModel).toEqual(["haiku", "haiku"]);
  });
});

describe("the model the client passes (#1751)", () => {
  it.each([
    ["new", { resume: false }],
    ["reopened", { resume: true }],
  ])(
    "wins in a %s session over the settings, the environment and the transcript",
    async (_w, o) => {
      Object.assign(cli, { transcript: OPUS, runs: SONNET });
      vi.stubEnv("ANTHROPIC_MODEL", "haiku");

      const { current } = await start({ ...o, client: "sonnet", settings: { model: "haiku" } });

      expect(current).toBe("sonnet");
      // Claude Code started on it.
      expect(cli.setModel).toEqual([]);
    },
  );

  it("is shown as the row it names, though `default` runs the same model", async () => {
    expect((await start({ client: "opus" })).current).toBe("opus");
  });

  it("is not shown when Claude Code runs another model", async () => {
    // A managed `deniedModels` bars it.
    cli.runs = SONNET;
    expect((await start({ client: "opus" })).current).toBe("sonnet");
  });
});

describe("a pinned Fable (#1794)", () => {
  it.each([
    ["no pin", {}, "fable"],
    ["a pin on another model", { model: "sonnet" }, "fable"],
    ["a pin on its id", { model: FABLE }, FABLE],
  ])("is offered by a reopened session with %s as a new session does", async (_w, settings, id) => {
    Object.assign(cli, {
      rows: [row("default", OPUS), row(FABLE, FABLE)],
      transcript: FABLE,
      runs: FABLE,
    });

    const { current, offered } = await start({ resume: true, settings });

    expect(current).toBe(id);
    expect(offered).toEqual(["default", id]);
  });

  it.each([
    { pin: "the client", settings: {}, client: FABLE },
    { pin: "ANTHROPIC_MODEL", settings: { env: { ANTHROPIC_MODEL: FABLE }, model: "opus" } },
    { pin: "settings.model", settings: { model: FABLE } },
  ])("keeps its row when $pin pins it", ({ settings, client }) => {
    expect(modelToAlias(FABLE, settings, client)).toBeUndefined();
  });

  it("gets its alias when the pin that applies is another one", () => {
    expect(modelToAlias(FABLE, { model: FABLE }, "opus")).toBe(FABLE);
  });
});
