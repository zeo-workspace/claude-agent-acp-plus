// The order in which the adapter finds the Claude CLI: CLAUDE_CODE_EXECUTABLE, then the SDK's
// optional platform package (npm installs, as upstream), then `claude` on PATH, then an error that
// says how to install Claude Code. The release bundle carries neither the SDK nor its platform
// package (Anthropic's all-rights-reserved software), so a packaged install depends on the third.

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  claudeCliMissingMessage,
  findClaudeOnPath,
  isExecutableFile,
  resolveClaudeCliPath,
} from "../claude-cli-path.js";
import { outdatedCliError } from "../cli-delivery.js";

const SDK_CLI = "/sdk/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude";
const withSdk = async () => SDK_CLI;
const withoutSdk = async () => undefined;

describe("resolveClaudeCliPath", () => {
  const onlyOptBin = (file: string) => file === join("/opt/bin", "claude");

  it("takes CLAUDE_CODE_EXECUTABLE first, even with claude on PATH and the SDK's", async () => {
    await expect(
      resolveClaudeCliPath({
        env: { CLAUDE_CODE_EXECUTABLE: "/custom/claude", PATH: "/opt/bin" },
        sdkPlatformCli: withSdk,
        isExecutable: onlyOptBin,
        platform: "linux",
      }),
    ).resolves.toEqual({ path: "/custom/claude", source: "env" });
  });

  it("takes the SDK's platform package before claude on PATH", async () => {
    await expect(
      resolveClaudeCliPath({
        env: { PATH: ["/usr/bin", "/opt/bin"].join(delimiter) },
        sdkPlatformCli: withSdk,
        isExecutable: onlyOptBin,
        platform: "linux",
      }),
    ).resolves.toEqual({ path: SDK_CLI, source: "sdk" });
  });

  it("falls back to claude on PATH when the SDK's platform package is absent", async () => {
    await expect(
      resolveClaudeCliPath({
        env: { PATH: ["/usr/bin", "/opt/bin"].join(delimiter) },
        sdkPlatformCli: withoutSdk,
        isExecutable: onlyOptBin,
        platform: "linux",
      }),
    ).resolves.toEqual({ path: join("/opt/bin", "claude"), source: "path" });
  });

  it("an empty CLAUDE_CODE_EXECUTABLE counts as unset", async () => {
    await expect(
      resolveClaudeCliPath({
        env: { CLAUDE_CODE_EXECUTABLE: "", PATH: "/opt/bin" },
        sdkPlatformCli: withoutSdk,
        isExecutable: onlyOptBin,
        platform: "linux",
      }),
    ).resolves.toMatchObject({ source: "path" });
  });

  it("with none of the three, says how to install Claude Code", async () => {
    const lookup = resolveClaudeCliPath({
      env: { PATH: "/usr/bin" },
      sdkPlatformCli: withoutSdk,
      isExecutable: () => false,
      platform: "linux",
    });
    await expect(lookup).rejects.toThrow(claudeCliMissingMessage("linux"));
    await expect(lookup).rejects.toThrow(/emerge dev-util\/claude-code/);
    await expect(lookup).rejects.toThrow(/CLAUDE_CODE_EXECUTABLE/);
  });
});

// Upstream #1752: Node cannot spawn a batch file (EINVAL), and npm's Windows `claude.cmd` only
// runs the package's `bin\claude.exe`, at a fixed path from the shim.
describe("CLAUDE_CODE_EXECUTABLE naming a Windows batch file", () => {
  const lookup = (named: string, natives: string[]) => ({
    env: { CLAUDE_CODE_EXECUTABLE: named },
    sdkPlatformCli: withoutSdk,
    platform: "win32" as const,
    // A native exe starts with "MZ"; a skipped postinstall leaves a text placeholder.
    readHeader: async (file: string) => (natives.includes(file) ? "MZ" : "#!"),
  });

  it.each([
    [
      "a global shim",
      "C:\\npm\\claude.cmd",
      "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
    ],
    [
      "a project's node_modules\\.bin shim",
      "C:\\p\\node_modules\\.bin\\CLAUDE.CMD",
      "C:\\p\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
    ],
  ])("runs the claude.exe beside %s", async (_label, named, exe) => {
    await expect(resolveClaudeCliPath(lookup(named, [exe]))).resolves.toEqual({
      path: exe,
      source: "env",
    });
  });

  it("refuses a batch file it cannot map to a native claude.exe", async () => {
    await expect(resolveClaudeCliPath(lookup("C:\\tools\\wrap.bat", []))).rejects.toThrow(
      /Cannot launch the Windows batch file named by CLAUDE_CODE_EXECUTABLE/,
    );
    await expect(resolveClaudeCliPath(lookup("C:\\npm\\claude.cmd", []))).rejects.toThrow(
      /native claude\.exe/,
    );
  });

  it("leaves a .cmd name alone off Windows", async () => {
    await expect(
      resolveClaudeCliPath({ ...lookup("/x/claude.cmd", []), platform: "linux" }),
    ).resolves.toEqual({ path: "/x/claude.cmd", source: "env" });
  });
});

describe("findClaudeOnPath", () => {
  it("never searches an empty or relative PATH entry (the cwd is the user's project)", () => {
    const seen: string[] = [];
    const found = findClaudeOnPath(
      { PATH: ["", ".", "bin", "/opt/bin"].join(delimiter) },
      (file) => {
        seen.push(file);
        return true;
      },
      "linux",
    );
    expect(found).toBe(join("/opt/bin", "claude"));
    expect(seen).toEqual([join("/opt/bin", "claude")]);
  });

  it("looks for claude.exe on Windows, never npm's claude.cmd shim", () => {
    const seen: string[] = [];
    findClaudeOnPath(
      { PATH: "/opt/bin" },
      (file) => {
        seen.push(file);
        return false;
      },
      "win32",
    );
    expect(seen).toEqual([join("/opt/bin", "claude.exe")]);
  });

  it("is undefined with no PATH at all", () => {
    expect(findClaudeOnPath({}, () => true, "linux")).toBeUndefined();
  });
});

describe.skipIf(process.platform === "win32")("isExecutableFile on a real directory", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "claude-cli-path-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("finds an executable claude and skips a non-executable one or a directory", () => {
    const plain = join(dir, "plain");
    const exec = join(dir, "exec");
    const asDir = join(dir, "dir");
    mkdirSync(plain);
    mkdirSync(exec);
    mkdirSync(join(asDir, "claude"), { recursive: true });
    writeFileSync(join(plain, "claude"), "#!/bin/sh\n");
    writeFileSync(join(exec, "claude"), "#!/bin/sh\n");
    chmodSync(join(exec, "claude"), 0o755);

    expect(isExecutableFile(join(plain, "claude"))).toBe(false);
    expect(isExecutableFile(join(asDir, "claude"))).toBe(false);
    expect(findClaudeOnPath({ PATH: [asDir, plain, exec].join(delimiter) })).toBe(
      join(exec, "claude"),
    );
  });
});

describe("outdatedCliError names the claude found on PATH", () => {
  const tooOld =
    "Claude Code process exited with code 1. stderr: error: unknown option '--initialize-fields=settings'";

  it.skipIf(process.platform === "win32")("names the PATH CLI and the version it needs", () => {
    const dir = mkdtempSync(join(tmpdir(), "claude-cli-path-"));
    try {
      writeFileSync(join(dir, "claude"), "#!/bin/sh\n");
      chmodSync(join(dir, "claude"), 0o755);
      const error = outdatedCliError(new Error(tooOld), { PATH: dir });
      expect(error?.message).toContain(`on PATH (${join(dir, "claude")}) is too old`);
      expect(error?.message).toContain("2.1.328");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves the failure alone with no claude on PATH (the SDK's own is new enough)", () => {
    expect(outdatedCliError(new Error(tooOld), { PATH: "" })).toBeUndefined();
  });
});
