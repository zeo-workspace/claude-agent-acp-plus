// Tests for upstream #1786 (parity round 27, item 255): Claude Code's own commands that do nothing
// over ACP are hidden only on rows the CLI marks `builtin`; a user's command with the same name stays.

import { describe, expect, it } from "vitest";
import type { SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import { getAvailableSlashCommands } from "../acp-agent.js";

const row = (name: string, builtin: boolean): SlashCommand =>
  ({ name, description: name, argumentHint: "", builtin }) as SlashCommand;

const HIDDEN = [
  "clear",
  "agents",
  "__remote-workflow",
  "workflow-launch-exec",
  "heapdump",
  "extra-usage",
  "design-consent",
  "design-revoke",
  "auto-mode-setup",
  "fast",
  "color",
  "doctor",
  "focus",
  "reload-plugins",
];

const names = (commands: SlashCommand[]) =>
  getAvailableSlashCommands(commands).map((command) => command.name);

describe("getAvailableSlashCommands", () => {
  it.each(HIDDEN)("hides the built-in %s", (name) => {
    expect(names([row(name, true), row("compact", true)])).toEqual(["compact", "rewind", "btw"]);
  });

  it("keeps a user's own command that shares a hidden name", () => {
    expect(names([row("clear", false), row("fast", false)])).toEqual([
      "clear",
      "fast",
      "rewind",
      "btw",
    ]);
  });
});
