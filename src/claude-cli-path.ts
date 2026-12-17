import { accessSync, constants, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { delimiter, isAbsolute, join, win32 } from "node:path";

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
  /** The first two bytes of `file` as text, or undefined when it cannot be read. */
  readHeader?: (file: string) => Promise<string | undefined>;
}

async function readFileHeader(file: string): Promise<string | undefined> {
  try {
    const handle = await open(file);
    try {
      const header = Buffer.alloc(2);
      await handle.read(header, 0, 2, 0);
      return header.toString();
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/**
 * Upstream #1752: the native `claude.exe` that npm's Windows `claude.cmd` shim runs. Node cannot
 * spawn a batch file (EINVAL), and the shim only runs the package's `bin\claude.exe`, which npm
 * installs at a fixed path from it: `node_modules\` beside a global shim, `..\` from a project's
 * `node_modules\.bin\`. Any other batch file may set up an environment or pick another CLI, so it
 * is refused rather than guessed at.
 */
async function windowsBatchCliPath(
  named: string,
  readHeader: (file: string) => Promise<string | undefined>,
): Promise<string> {
  if (win32.basename(named).toLowerCase() === "claude.cmd") {
    for (const modules of ["node_modules", ".."]) {
      const exe = win32.join(
        win32.dirname(named),
        modules,
        "@anthropic-ai",
        "claude-code",
        "bin",
        "claude.exe",
      );
      // A skipped Claude Code postinstall leaves a text placeholder at bin\claude.exe.
      if ((await readHeader(exe)) === "MZ") return exe;
    }
  }
  throw new Error(
    `Cannot launch the Windows batch file named by CLAUDE_CODE_EXECUTABLE (${named}). ` +
      `Set CLAUDE_CODE_EXECUTABLE to the native claude.exe, or unset it to use the Claude Code ` +
      `found on PATH.`,
  );
}

/**
 * The Claude CLI this adapter spawns, in this order:
 *
 * 1. `CLAUDE_CODE_EXECUTABLE`, as named; on Windows, npm's `claude.cmd` shim is mapped to the
 *    `claude.exe` it runs (upstream #1752), and any other batch file is refused.
 * 2. The SDK's optional platform package (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`),
 *    which an npm install fetches from Anthropic's registry — the CLI the SDK was released with,
 *    as upstream resolves it.
 * 3. `claude` on `PATH` — the Claude Code the user installed as Anthropic publishes it
 *    (Gentoo's `dev-util/claude-code` puts it at `/opt/bin/claude`; the native installer at
 *    `~/.local/bin/claude`).
 *
 * Why the third step exists: this adapter's release bundle carries neither the SDK nor its
 * platform package. Both are Anthropic's all-rights-reserved software, not ours to redistribute,
 * so a packaged install (the bentoo overlay's) has no platform package and runs the Claude Code
 * installed from Anthropic.
 */
export async function resolveClaudeCliPath(
  lookup: ClaudeCliLookup,
): Promise<{ path: string; source: ClaudeCliSource }> {
  const named = lookup.env.CLAUDE_CODE_EXECUTABLE;
  if (named) {
    if ((lookup.platform ?? process.platform) === "win32" && /\.(cmd|bat)$/i.test(named)) {
      return {
        path: await windowsBatchCliPath(named, lookup.readHeader ?? readFileHeader),
        source: "env",
      };
    }
    return { path: named, source: "env" };
  }
  const fromSdk = await lookup.sdkPlatformCli();
  if (fromSdk) return { path: fromSdk, source: "sdk" };
  const onPath = findClaudeOnPath(lookup.env, lookup.isExecutable, lookup.platform);
  if (onPath) return { path: onPath, source: "path" };
  throw new Error(claudeCliMissingMessage(lookup.platform ?? process.platform));
}

/** The error when no Claude CLI is found anywhere, naming how to get one. */
export function claudeCliMissingMessage(platform: ClaudeCliPlatform = process.platform): string {
  return (
    `Claude Code was not found: no CLAUDE_CODE_EXECUTABLE, no @anthropic-ai/claude-agent-sdk ` +
    `platform package for ${platform}-${process.arch}, and no ${claudeCliFileName(platform)} on PATH. ` +
    `Install Claude Code as Anthropic publishes it (https://code.claude.com/docs/en/setup; ` +
    `on Gentoo, emerge dev-util/claude-code), or set CLAUDE_CODE_EXECUTABLE to its path.`
  );
}
