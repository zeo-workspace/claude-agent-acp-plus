import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

/**
 * Whether the error flag of `result` says that its work failed.
 *
 * Not on a `success` result whose flag only says that auto mode refused
 * actions it could not check (Claude Code 2.1.337): `terminal_reason` is
 * `completed`, a `permission_denials` entry has `auto_mode_unchecked`, and
 * `result` is Claude's last text, not an error text. The work ran to its end;
 * Claude Code tells the user of the refusals in an `informational` warning,
 * and each refused call fails with the reason. Before 2.1.337 such a result
 * had no error flag, and reading it as a failure turns Claude's own answer
 * into an "Internal error".
 *
 * An API error that ends such a turn still fails it: `terminal_reason` is
 * then `api_error`, and `result` is the error text.
 *
 * Ported from upstream claude-agent-acp #1784 (`src/result-end.ts`), parity
 * round 27, item 245.
 */
export function isFailedResult(result: SDKResultMessage): boolean {
  if (!result.is_error) return false;
  return !(
    result.subtype === "success" &&
    result.terminal_reason === "completed" &&
    result.permission_denials.some((denial) => denial.auto_mode_unchecked !== undefined)
  );
}

/**
 * Where auto mode's safety check does not run, as behind a gateway that drops
 * it, Claude Code sends an action that needs the check to `canUseTool` instead
 * of refusing it (SDK 0.3.339), and the client shows the request to the user.
 * The request allows that one call only: Claude Code sets
 * `suppressAlwaysAllowRule` and `defaultToNo` on it, which the permission
 * options already honour.
 *
 * The SDK asks for the option only where a person answers. A client that
 * answers permission requests by itself passes `false` in
 * `_meta.claudeCode.options`, which is spread after this.
 *
 * Ported from upstream claude-agent-acp #1814, parity round 27, item 245.
 */
export const AUTO_MODE_ASKS = { askWhenAutoModeCannotCheck: true } as const;
