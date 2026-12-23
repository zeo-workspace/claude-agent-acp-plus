import type { SDKHookResponseMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import {
  HookActivity,
  hookFailureNotice,
  hookLogLine,
  hookMatcher,
  isHookFailure,
  matcherSelects,
  preToolUseBlock,
  stampHookBlock,
} from "../hook-activity.js";

function response(fields: Partial<SDKHookResponseMessage>): SDKHookResponseMessage {
  return {
    type: "system",
    subtype: "hook_response",
    hook_id: "h1",
    hook_name: "PreToolUse:Write",
    hook_event: "PreToolUse",
    output: "",
    stdout: "",
    stderr: "",
    outcome: "success",
    uuid: "00000000-0000-0000-0000-000000000000",
    session_id: "s1",
    ...fields,
  } as SDKHookResponseMessage;
}

function refusedCard(toolName: string, nonExecutionKind = "permission-rule") {
  return {
    sessionUpdate: "tool_call_update",
    toolCallId: "t1",
    status: "failed",
    _meta: { claudeCode: { toolName, nonExecutionKind } },
  };
}

describe("hook matcher", () => {
  it("splits the matcher off a tool hook name", () => {
    expect(hookMatcher("PreToolUse:Write|Edit", "PreToolUse")).toBe("Write|Edit");
    expect(hookMatcher("Stop", "Stop")).toBe("");
  });

  it("selects by exact name, regex, empty and star", () => {
    expect(matcherSelects("Write", "Write")).toBe(true);
    expect(matcherSelects("Write|Edit", "Edit")).toBe(true);
    expect(matcherSelects("mcp__.*", "mcp__fs__read")).toBe(true);
    expect(matcherSelects("", "Bash")).toBe(true);
    expect(matcherSelects("*", "Bash")).toBe(true);
    expect(matcherSelects("Write", "WriteFile")).toBe(false);
    expect(matcherSelects("(", "Bash")).toBe(false);
  });
});

describe("hook log lines", () => {
  it("says nothing of a hook that succeeded", () => {
    expect(hookLogLine(response({ exit_code: 0 }))).toBeUndefined();
  });

  it("names a failed, a blocking and a cancelled hook, by names and codes only", () => {
    expect(
      hookLogLine(response({ outcome: "error", exit_code: 1, stderr: "token=abc", stdout: "x" })),
    ).toBe('[hook/response] event=PreToolUse name="PreToolUse:Write" outcome=error exit=1');
    expect(hookLogLine(response({ outcome: "error", exit_code: 2 }))).toContain("exit=2");
    expect(hookLogLine(response({ outcome: "cancelled" }))).toBe(
      '[hook/response] event=PreToolUse name="PreToolUse:Write" outcome=cancelled exit=none',
    );
  });
});

describe("hook outcomes", () => {
  it("records a PreToolUse refusal by exit 2 or a JSON deny", () => {
    expect(preToolUseBlock(response({ exit_code: 2, outcome: "error" }))).toEqual({
      hookName: "PreToolUse:Write",
      hookEvent: "PreToolUse",
    });
    const deny = JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny" } });
    expect(preToolUseBlock(response({ exit_code: 0, stdout: deny }))).toBeDefined();
    expect(preToolUseBlock(response({ stdout: '{"decision":"block"}' }))).toBeDefined();
  });

  it("does not record an allow, a non-JSON stdout or another event", () => {
    const allow = JSON.stringify({ hookSpecificOutput: { permissionDecision: "allow" } });
    expect(preToolUseBlock(response({ exit_code: 0, stdout: allow }))).toBeUndefined();
    expect(preToolUseBlock(response({ exit_code: 0, stdout: "{not json" }))).toBeUndefined();
    expect(
      preToolUseBlock(response({ hook_event: "Stop", hook_name: "Stop", exit_code: 2 })),
    ).toBeUndefined();
  });

  it("counts an error as a failure unless it is the block exit code", () => {
    expect(isHookFailure(response({ outcome: "error", exit_code: 1 }))).toBe(true);
    expect(isHookFailure(response({ outcome: "error" }))).toBe(true);
    expect(isHookFailure(response({ outcome: "error", exit_code: 2 }))).toBe(false);
    expect(isHookFailure(response({ outcome: "cancelled", exit_code: 1 }))).toBe(false);
    expect(isHookFailure(response({ outcome: "success", exit_code: 0 }))).toBe(false);
  });

  it("builds a warning with the exit code and a bounded stderr", () => {
    const stderr = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
    const notice = hookFailureNotice(
      response({ hook_name: "PostToolUse:Bash", outcome: "error", exit_code: 1, stderr }),
    );
    expect(notice.severity).toBe("warning");
    expect(notice.title).toBe("Hook PostToolUse:Bash failed (exit 1)");
    expect(notice.description?.split("\n")).toEqual([
      "line 0",
      "line 1",
      "line 2",
      "line 3",
      "line 4",
      "line 5",
      "…",
    ]);
  });

  it("omits the exit code and the detail when there are none", () => {
    const notice = hookFailureNotice(response({ hook_name: "Stop", outcome: "error" }));
    expect(notice).toEqual({ severity: "warning", title: "Hook Stop failed" });
  });

  it("notices one distinct failure once per session", () => {
    const activity = new HookActivity();
    const broken = response({ outcome: "error", exit_code: 1, stderr: "boom\nmore" });
    expect(activity.firstFailure(broken)).toBe(true);
    expect(activity.firstFailure(broken)).toBe(false);
    expect(
      activity.firstFailure(response({ outcome: "error", exit_code: 1, stderr: "other" })),
    ).toBe(true);
  });
});

describe("stampHookBlock", () => {
  it("marks the refused card and leaves nonExecutionKind as sent", () => {
    const activity = new HookActivity();
    activity.recordBlock({ hookName: "PreToolUse:Write", hookEvent: "PreToolUse" });
    const card = refusedCard("Write");
    expect(stampHookBlock(card, activity)).toBe(true);
    expect(card._meta.claudeCode).toEqual({
      toolName: "Write",
      nonExecutionKind: "permission-rule",
      blockedByHook: { hookName: "PreToolUse:Write", hookEvent: "PreToolUse" },
    });
  });

  it("claims each block once, oldest matching first", () => {
    const activity = new HookActivity();
    activity.recordBlock({ hookName: "PreToolUse:Bash", hookEvent: "PreToolUse" });
    activity.recordBlock({ hookName: "PreToolUse:Write", hookEvent: "PreToolUse" });
    expect(stampHookBlock(refusedCard("Write"), activity)).toBe(true);
    expect(stampHookBlock(refusedCard("Write"), activity)).toBe(false);
    expect(stampHookBlock(refusedCard("Bash"), activity)).toBe(true);
  });

  it("ignores a card a rule refused, another kind, or no pending block", () => {
    const activity = new HookActivity();
    expect(stampHookBlock(refusedCard("Write"), activity)).toBe(false);
    activity.recordBlock({ hookName: "PreToolUse:Write", hookEvent: "PreToolUse" });
    expect(stampHookBlock(refusedCard("Write", "user-rejected"), activity)).toBe(false);
    expect(stampHookBlock(refusedCard("Bash"), activity)).toBe(false);
    expect(stampHookBlock(refusedCard("Write"), undefined)).toBe(false);
    expect(stampHookBlock({ ...refusedCard("Write"), status: "completed" }, activity)).toBe(false);
  });
});
