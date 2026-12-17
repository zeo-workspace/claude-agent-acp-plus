import { RequestError } from "@agentclientprotocol/sdk/unstable";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { findClaudeOnPath } from "./claude-cli-path.js";

/** How an option reaches the Claude CLI: in a flag, or over stdin in the SDK's initialize request. */
export type CliDelivery = NonNullable<Options["mcpServersDelivery"]>;

/**
 * The SDK options that say how a session's MCP servers and its `settings` reach the Claude CLI.
 * Ported from upstream claude-agent-acp #1647 and #1669 (`src/claude-cli.ts` `cliDelivery()`).
 *
 * Why: with the SDK default (`'argv'`) the client's MCP servers travel in one `--mcp-config` flag
 * and the settings in `--settings`, so every stdio server's `env` and every remote server's
 * `headers` (API keys, bearer tokens) sit on the CLI's command line, where any other user of the
 * machine can read them in `/proc/<pid>/cmdline` (SDK 0.3.326 `sdk.d.ts`, `mcpServersDelivery`).
 *
 * - `'initialize'` for every CLI: over stdin, in the SDK's initialize request. That includes a CLI
 *   that `CLAUDE_CODE_EXECUTABLE` names (upstream #1741) or that is found on `PATH`, which must then
 *   be 2.1.328 or newer; an older one fails the session at startup with {@link outdatedCliError}'s message.
 * - `settings` stay `'argv'` when the client's `extraArgs` carry `settings` (the CLI refuses both
 *   at once: "--initialize-fields=settings cannot be used with --settings") or `sdk-url` (such a
 *   session cannot read the request at launch, and the SDK keeps its MCP servers in the flag too).
 *
 * The SDK reads `settingsDelivery` (0.3.328) without declaring it in `sdk.d.ts`, so nothing fails
 * to compile if a later SDK drops it. Spread before the client's own options, so a client's
 * explicit `mcpServersDelivery`/`settingsDelivery` wins.
 */
export function cliDelivery(clientExtraArgs: Options["extraArgs"]): {
  mcpServersDelivery: CliDelivery;
  settingsDelivery: CliDelivery;
} {
  const settingsInFlag = Object.keys(clientExtraArgs ?? {}).some(
    (name) => name === "settings" || name === "sdk-url" || name.startsWith("sdk-url="),
  );
  return {
    mcpServersDelivery: "initialize",
    settingsDelivery: settingsInFlag ? "argv" : "initialize",
  };
}

// The two startup failures of a CLI too old to read MCP servers and settings over stdin
// (CLI 2.1.323).
const OUTDATED_CLI = /is too old to read MCP servers|unknown option '--initialize-fields/;

/**
 * One actionable error for a CLI too old for stdin delivery, instead of the CLI's bare exit text:
 * the one `CLAUDE_CODE_EXECUTABLE` names (ported from upstream #1741), or the `claude` on `PATH`
 * that `resolveClaudeCliPath()` falls back to when the SDK's platform package is not installed.
 * The SDK's platform package is always new enough, so a failure with neither is left to the
 * caller.
 */
export function outdatedCliError(
  error: unknown,
  env: Record<string, string | undefined> = process.env,
): RequestError | undefined {
  if (!(error instanceof Error) || !OUTDATED_CLI.test(error.message)) return undefined;
  const named = env.CLAUDE_CODE_EXECUTABLE;
  if (named) {
    return RequestError.internalError(
      { details: error.message },
      `The Claude Code that CLAUDE_CODE_EXECUTABLE names (${named}) is too old: it cannot take a session's MCP servers and settings over stdin. Update it to 2.1.328 or newer, or unset CLAUDE_CODE_EXECUTABLE to use the claude on PATH.`,
    );
  }
  const onPath = findClaudeOnPath(env);
  if (!onPath) return undefined;
  return RequestError.internalError(
    { details: error.message },
    `The Claude Code on PATH (${onPath}) is too old: it cannot take a session's MCP servers and settings over stdin. Update it to 2.1.328 or newer, or set CLAUDE_CODE_EXECUTABLE to a newer one.`,
  );
}
