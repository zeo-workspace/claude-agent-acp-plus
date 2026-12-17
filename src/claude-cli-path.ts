import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

/** A `process.platform` value; spelled this way because eslint has no `NodeJS` global. */
export type ClaudeCliPlatform = typeof process.platform;

/** Where the Claude CLI that {@link resolveClaudeCliPath} picked came from. */
export type ClaudeCliSource = "env" | "path" | "sdk";

/** The CLI file name per platform: the native binary, never npm's `claude.cmd` batch shim. */
export function claudeCliFileName(platform: ClaudeCliPlatform = process.platform): string {
  return platform === "win32" ? "claude.exe" : "claude";
}

/** Whether `file` is a regular file this process may execute. */
export function isExecutableFile(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The first `claude` on `PATH`, or undefined.
 *
 * Only absolute `PATH` entries are searched. An empty or relative entry (`::`, `.`) means the
 * current directory, and this adapter runs with the user's project as its cwd, so a `claude`
 * committed to a repository would otherwise be spawned with the user's credentials.
 */
export function findClaudeOnPath(
  env: Record<string, string | undefined>,
  isExecutable: (file: string) => boolean = isExecutableFile,
  platform: ClaudeCliPlatform = process.platform,
): string | undefined {
  const name = claudeCliFileName(platform);
  for (const directory of (env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(directory)) continue;
    const candidate = join(directory, name);
    if (isExecutable(candidate)) return candidate;
  }
  return undefined;
}

/** What {@link resolveClaudeCliPath} reads, passed in so the order can be tested. */
export interface ClaudeCliLookup {
  env: Record<string, string | undefined>;
  /** The SDK's platform-specific package binary, when that optional dependency is installed. */
  sdkPlatformCli: () => Promise<string | undefined>;
  isExecutable?: (file: string) => boolean;
  platform?: ClaudeCliPlatform;
}

/**
 * The Claude CLI this adapter spawns, in this order:
 *
 * 1. `CLAUDE_CODE_EXECUTABLE`, as named.
 * 2. `claude` on `PATH` — the Claude Code the user installed as Anthropic publishes it
 *    (Gentoo's `dev-util/claude-code` puts it at `/opt/bin/claude`; the native installer at
 *    `~/.local/bin/claude`).
 * 3. The SDK's optional platform package (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`),
 *    which an npm install fetches from Anthropic's registry.
 *
 * Why the system CLI comes before the SDK's: this adapter's release bundle no longer carries the
 * SDK's platform package. That binary is Anthropic's all-rights-reserved Claude Code, and
 * redistributing it in a release asset is not ours to do; Claude Code is to be installed as
 * Anthropic publishes it. An npm install without a `claude` on `PATH` still runs as before.
 */
export async function resolveClaudeCliPath(
  lookup: ClaudeCliLookup,
): Promise<{ path: string; source: ClaudeCliSource }> {
  const named = lookup.env.CLAUDE_CODE_EXECUTABLE;
  if (named) return { path: named, source: "env" };
  const onPath = findClaudeOnPath(lookup.env, lookup.isExecutable, lookup.platform);
  if (onPath) return { path: onPath, source: "path" };
  const fromSdk = await lookup.sdkPlatformCli();
  if (fromSdk) return { path: fromSdk, source: "sdk" };
  throw new Error(claudeCliMissingMessage(lookup.platform ?? process.platform));
}

/** The error when no Claude CLI is found anywhere, naming how to get one. */
export function claudeCliMissingMessage(platform: ClaudeCliPlatform = process.platform): string {
  return (
    `Claude Code was not found: no CLAUDE_CODE_EXECUTABLE, no ${claudeCliFileName(platform)} on PATH, ` +
    `and no @anthropic-ai/claude-agent-sdk platform package for ${platform}-${process.arch}. ` +
    `Install Claude Code as Anthropic publishes it (https://code.claude.com/docs/en/setup; ` +
    `on Gentoo, emerge dev-util/claude-code), or set CLAUDE_CODE_EXECUTABLE to its path.`
  );
}
