/**
 * Upstream #1824: a typed `/clear`, `/reset` or `/new` is refused with -32600
 * before anything reaches Claude Code, because the new conversation it starts
 * is one a later `session/load` of this session id cannot find.
 */
import { describe, expect, it, vi } from "vitest";
import type { SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import {
  ClaudeAcpAgent,
  type AcpClient,
  claudeCodeOffersCommand,
  promptToClaude,
} from "../acp-agent.js";
import { refuseTypedClear, typedClearCommand } from "../typed-clear.js";
import { mockSessionState } from "./session-doubles.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/claude-agent-sdk")>();
  return {
    ...actual,
    query: vi.fn(() => {
      throw new Error("Unexpected real SDK call");
    }),
  };
});

const text = (value: string) => [{ type: "text" as const, text: value }];
const message = (prompt: ReturnType<typeof text>) => promptToClaude({ sessionId: "s", prompt });

/** Claude Code's `/clear`, as Claude Code 2.1.341 lists it. */
const CLAUDE_CODE_CLEAR: SlashCommand = {
  name: "clear",
  description: "Start a new session with empty context",
  argumentHint: "[name]",
  builtin: true,
} as SlashCommand;
const userCommand = (name: string) =>
  ({ name, description: "", argumentHint: "" }) as unknown as SlashCommand;
const offered = (commands: readonly SlashCommand[], name: string) =>
  claudeCodeOffersCommand(commands, undefined, name);

describe("typedClearCommand", () => {
  it.each([
    ["/clear", "clear"],
    ["/clear my name", "clear"],
    ["/reset", "reset"],
    ["/new later", "new"],
  ])("reads %s as Claude Code's clear", (typed, name) => {
    expect(typedClearCommand(message(text(typed)))).toBe(name);
  });

  it("reads only the last block, as Claude Code does", () => {
    expect(typedClearCommand(message([...text("context"), ...text("/clear")]))).toBe("clear");
    expect(typedClearCommand(message([...text("/clear"), ...text("context")]))).toBeUndefined();
  });

  it.each([" /clear", "/CLEAR", "/clearly", "/newer", "clear"])("lets %s through", (typed) => {
    expect(typedClearCommand(message(text(typed)))).toBeUndefined();
  });
});

describe("refuseTypedClear", () => {
  it("refuses Claude Code's /clear with -32600", async () => {
    await expect(
      refuseTypedClear(message(text("/clear")), async () => [CLAUDE_CODE_CLEAR], offered),
    ).rejects.toMatchObject({
      code: -32600,
      message: expect.stringContaining("Start a new session to clear the context."),
    });
  });

  it("lets a user's own /clear run", async () => {
    await expect(
      refuseTypedClear(message(text("/clear")), async () => [userCommand("clear")], offered),
    ).resolves.toBeUndefined();
  });

  it("refuses /reset beside a user's /clear: it still runs Claude Code's", async () => {
    await expect(
      refuseTypedClear(message(text("/reset")), async () => [userCommand("clear")], offered),
    ).rejects.toMatchObject({ code: -32600 });
  });
});

describe("the agent", () => {
  it("refuses a prompt and a steer of /clear and sends Claude Code nothing", async () => {
    const sessionUpdate = vi.fn(async () => {});
    const agent = new ClaudeAcpAgent({ sessionUpdate } as unknown as AcpClient, {
      log: () => {},
      error: () => {},
    });
    const push = vi.fn();
    agent.sessions["s1"] = mockSessionState(
      {
        input: { push, end: vi.fn() },
        query: { supportedCommands: async () => [CLAUDE_CODE_CLEAR] },
      },
      undefined,
      "s1",
    );

    await expect(agent.prompt({ sessionId: "s1", prompt: text("/clear") })).rejects.toMatchObject({
      code: -32600,
      message:
        "Invalid request: /clear would start a new conversation that this session can't follow. Start a new session to clear the context.",
    });
    await expect(agent.steer({ sessionId: "s1", prompt: text("/reset") })).rejects.toMatchObject({
      code: -32600,
      message: expect.stringContaining("/reset would start a new conversation"),
    });

    expect(push).not.toHaveBeenCalled();
    expect(sessionUpdate).not.toHaveBeenCalled();
  });
});
