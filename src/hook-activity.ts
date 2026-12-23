import type { SDKHookResponseMessage } from "@anthropic-ai/claude-agent-sdk";
import { type SessionNotice, MAX_NOTICE_TITLE_LENGTH, noticePlainText } from "./session-notices.js";

/**
 * Hook activity in the thread (zeo#1, docs/AGENT-HOOKS-PROPOSAL.md step 1).
 *
 * Measured before this existed (hub `docs/assets/agent-hooks-step0-2026-12-12/`):
 * a PreToolUse block already reached the client as a failed tool card, but
 * labelled `permission-rule`; a hook that failed without blocking reached it
 * not at all. So this surfaces exactly two things and nothing else, by the
 * operator's choice ("only what matters"): a warning notice when a hook
 * fails, and a `blockedByHook` mark on the card a hook blocked. An allow, a
 * success and a `systemMessage` (already a notice) stay as they were.
 */

/** Claude Code's "block" exit code: PreToolUse refuses the call, Stop and
 *  UserPromptSubmit feed stderr back. A deliberate outcome, not a failure.
 *  Docs: https://code.claude.com/docs/en/hooks#exit-code-2-behavior */
export const HOOK_BLOCK_EXIT_CODE = 2;

/** How much of a failing hook's stderr a notice carries: enough to recognise
 *  the error, short enough for a callout. */
const DETAIL_MAX_LINES = 6;
const DETAIL_MAX_CHARS = 500;

/** Blocks waiting for their tool card. Bounded because a block whose card
 *  never fails as `permission-rule` (a newer CLI labelling it otherwise) would
 *  otherwise stay forever; the oldest goes first. */
const MAX_PENDING_BLOCKS = 32;

export type HookBlock = { hookName: string; hookEvent: string };

/** The matcher half of a hook name. Claude Code names a tool hook
 *  `<event>:<matcher>` (`PreToolUse:Write`); a bare event name has none. */
export function hookMatcher(hookName: string, hookEvent: string): string {
  return hookName.startsWith(`${hookEvent}:`) ? hookName.slice(hookEvent.length + 1) : "";
}

/** Whether a hook matcher selects `toolName`. Claude Code matches a matcher
 *  as an exact name or a regular expression, and empty or `*` as every tool.
 *  Docs: https://code.claude.com/docs/en/hooks#matchers */
export function matcherSelects(matcher: string, toolName: string): boolean {
  if (matcher === "" || matcher === "*") return true;
  if (matcher === toolName) return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(toolName);
  } catch {
    return false;
  }
}

/** A JSON decision on stdout that refuses the call: `permissionDecision:
 *  "deny"`, or the older top-level `decision: "block"`. */
function stdoutDenies(stdout: string): boolean {
  const text = stdout.trim();
  if (!text.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(text) as {
      decision?: unknown;
      hookSpecificOutput?: { permissionDecision?: unknown };
    };
    return parsed.hookSpecificOutput?.permissionDecision === "deny" || parsed.decision === "block";
  } catch {
    return false;
  }
}

/** The block a PreToolUse hook response records, if it refused the call. */
export function preToolUseBlock(message: SDKHookResponseMessage): HookBlock | undefined {
  if (message.hook_event !== "PreToolUse") return undefined;
  const refused = message.exit_code === HOOK_BLOCK_EXIT_CODE || stdoutDenies(message.stdout);
  return refused ? { hookName: message.hook_name, hookEvent: message.hook_event } : undefined;
}

/** Whether a hook response is a failure the user should hear about: an error
 *  outcome that is not the deliberate block exit code. A cancelled hook was
 *  stopped with its turn, and says nothing about the hook. */
export function isHookFailure(message: SDKHookResponseMessage): boolean {
  return message.outcome === "error" && message.exit_code !== HOOK_BLOCK_EXIT_CODE;
}

/** The log line a hook response is worth, if any. A success says nothing: a
 *  project with a few hooks runs them on every tool call, and those lines were
 *  92 to 97 % of Zeo's log, which kept 13 minutes of history per megabyte
 *  (measured 2026-12-22). Names and codes only: a hook's stdout and stderr may
 *  hold anything the user's script printed. */
export function hookLogLine(message: SDKHookResponseMessage): string | undefined {
  if (message.outcome === "success") return undefined;
  return `[hook/response] event=${message.hook_event} name=${JSON.stringify(message.hook_name)} outcome=${message.outcome} exit=${message.exit_code ?? "none"}`;
}

function failureDetail(message: SDKHookResponseMessage): string | undefined {
  const raw = (message.stderr.trim() || message.stdout.trim() || message.output.trim()).trim();
  if (!raw) return undefined;
  const lines = raw.split(/\r?\n/);
  let detail = lines.slice(0, DETAIL_MAX_LINES).join("\n");
  if (detail.length > DETAIL_MAX_CHARS) detail = `${detail.slice(0, DETAIL_MAX_CHARS - 1)}…`;
  else if (lines.length > DETAIL_MAX_LINES) detail = `${detail}\n…`;
  return noticePlainText(detail);
}

/** The warning notice for a failed hook. */
export function hookFailureNotice(message: SDKHookResponseMessage): SessionNotice {
  const exit = message.exit_code !== undefined ? ` (exit ${message.exit_code})` : "";
  let title = `Hook ${message.hook_name} failed${exit}`;
  if (title.length > MAX_NOTICE_TITLE_LENGTH)
    title = `${title.slice(0, MAX_NOTICE_TITLE_LENGTH - 1)}…`;
  const description = failureDetail(message);
  return { severity: "warning", title, ...(description ? { description } : {}) };
}

/**
 * Per-session hook state: blocks waiting for the card they explain, and the
 * failures already noticed. A broken PostToolUse hook fails on every call it
 * matches; one notice per distinct failure is the signal, the rest is noise.
 */
export class HookActivity {
  private readonly pending: HookBlock[] = [];
  private readonly noticed = new Set<string>();

  recordBlock(block: HookBlock): void {
    this.pending.push(block);
    if (this.pending.length > MAX_PENDING_BLOCKS) this.pending.shift();
  }

  /** Takes the oldest pending block whose matcher selects `toolName`. */
  claimBlock(toolName: string): HookBlock | undefined {
    const index = this.pending.findIndex((block) =>
      matcherSelects(hookMatcher(block.hookName, block.hookEvent), toolName),
    );
    return index === -1 ? undefined : this.pending.splice(index, 1)[0];
  }

  /** True the first time a failure with this hook, exit code and first stderr
   *  line is seen in the session. */
  firstFailure(message: SDKHookResponseMessage): boolean {
    const firstLine = message.stderr.trim().split(/\r?\n/, 1)[0] ?? "";
    const key = `${message.hook_name}\u0000${message.exit_code ?? ""}\u0000${firstLine}`;
    if (this.noticed.has(key)) return false;
    this.noticed.add(key);
    return true;
  }
}

/** Stamps a failed `permission-rule` tool card with the hook that blocked it,
 *  when one is pending. Additive: `nonExecutionKind` is left as the CLI sent
 *  it, so a client keyed on it sees no change. Returns whether it stamped. */
export function stampHookBlock(
  update: {
    sessionUpdate: string;
    status?: string | null;
    _meta?: { [key: string]: unknown } | null;
  },
  activity: HookActivity | undefined,
): boolean {
  if (!activity || update.sessionUpdate !== "tool_call_update" || update.status !== "failed") {
    return false;
  }
  const claudeCode = update._meta?.claudeCode as
    { toolName?: unknown; nonExecutionKind?: unknown; [key: string]: unknown } | undefined;
  if (
    claudeCode?.nonExecutionKind !== "permission-rule" ||
    typeof claudeCode.toolName !== "string"
  ) {
    return false;
  }
  const block = activity.claimBlock(claudeCode.toolName);
  if (!block) return false;
  update._meta = { ...update._meta, claudeCode: { ...claudeCode, blockedByHook: block } };
  return true;
}
