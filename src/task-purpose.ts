/**
 * Zeo next proposal §6.2 (ask 30, batch 4 of the 2026-11-29 proposal, ask 20): what a shell
 * task is for — CI, Deploy, Watch, Test, Lint, Format, Build or Install — so a client can tag
 * a task at a glance, and the tag follows the task as its execution changes.
 *
 * Three sources, in this order:
 * 1. The command, by a small rule table (`taskPurpose`). Matching is on whole words after the
 *    usual wrappers (env assignments, `cd … &&`, `sudo`), so `latest-artifact` is not `test`.
 *    Order matters: a CI run or a deploy beats what it runs, a watcher beats the test or build
 *    it repeats.
 * 2. A package-manager script (`npm run check`) whose name says nothing is resolved through
 *    the `package.json` of the directory it runs in, and its body is classified instead.
 * 3. While the task runs, its output (`PurposeTracker`): `Compiling …` is a build, `running 12
 *    tests` a test. A new reading must hold for `PURPOSE_SETTLE_MS` before it replaces the
 *    current one, so a `cargo test` that compiles for a second does not flicker to Build and
 *    back (operator, 2026-11-29: one tag, changing with hysteresis).
 *
 * The command is read here and dropped: the feed publishes only the tag. task-feed.ts never
 * copies a command line onto the wire or into a log, because a command can carry a secret,
 * and this keeps that rule. Unknown commands get no tag.
 */

import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

export type TaskPurpose =
  "ci" | "deploy" | "watch" | "test" | "lint" | "format" | "build" | "install";

/** Words that make a command a CI run, wherever they appear as a command. */
const CI_RULES: RegExp[] = [/\bgh\s+run\s+watch\b/, /(^|[;&|]\s*)act(\s|$)/];

/** Shipping something out: a deploy, a release upload or a registry publish. */
const DEPLOY_RULES: RegExp[] = [
  /\b(wrangler|cf|fly|flyctl|netlify|railway|firebase)\s+deploy\b/,
  /\bvercel(\s+(deploy|--prod)\b|\s*$)/,
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?deploy\b/,
  /\b(npm|pnpm|yarn|cargo)\s+publish\b/,
  /\bkubectl\s+(apply|rollout)\b/,
  /\bhelm\s+(upgrade|install)\b/,
  /\b(terraform|tofu)\s+apply\b/,
  /(^|[;&|]\s*)ansible-playbook(\s|$)/,
  /\b(docker|podman)\s+push\b/,
];

const WATCH_RULES: RegExp[] = [
  /\bcargo\s+watch\b/,
  /\bwatchexec\b/,
  /(^|\s)--watch(=true)?(\s|$)/,
  /\bnodemon\b/,
];

const TEST_RULES: RegExp[] = [
  /\bcargo\s+(test|nextest)\b/,
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b/,
  /\bvitest\b/,
  /\bjest\b/,
  /\bpytest\b/,
  /\bgo\s+test\b/,
  /\bbats\b/,
  /\bctest\b/,
];

/** A check that changes nothing: linters, and formatters run with `--check`. */
const LINT_RULES: RegExp[] = [
  /(^|[;&|]\s*)(npx\s+)?(eslint|biome\s+(lint|check|ci)|stylelint|markdownlint)(\s|$)/,
  /(^|[;&|]\s*)(ruff(?!\s+format\b)(\s+check)?|flake8|pylint|mypy|shellcheck|golangci-lint|staticcheck|actionlint|zizmor|hadolint)(\s|$)/,
  /\bcargo\s+(clippy|check)\b/,
  /\bcargo\s+fmt\b.*\s--check\b/,
  /\b(prettier|black|shfmt|ruff\s+format)\b.*\s(--check|-d|--diff)\b/,
  /\btsc\b.*\s--noEmit\b/,
  /\bgo\s+vet\b/,
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(lint|check|typecheck)(:\S+)?(\s|$)/,
];

/** A formatter that writes. Checked after `LINT_RULES`, which claim the `--check` forms. */
const FORMAT_RULES: RegExp[] = [
  /\bcargo\s+fmt\b/,
  /(^|[;&|]\s*)(npx\s+)?(prettier|black|shfmt|gofmt|rustfmt|clang-format)(\s|$)/,
  /\bruff\s+format\b/,
  /\bbiome\s+format\b/,
  /\bgo\s+fmt\b/,
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(format|fmt)(:\S+)?(\s|$)/,
];

const BUILD_RULES: RegExp[] = [
  /\bcargo\s+(build|b)\b/,
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?build\b/,
  /(^|[;&|]\s*)(make|ninja|meson|cmake)(\s|$)/,
  /(^|[;&|]\s*)tsc(\s|$)/,
  /(^|[;&|]\s*)(emerge|ebuild)(\s|$)/,
  /\bgo\s+build\b/,
  /\b(docker|podman)\s+build\b/,
];

/** Fetching dependencies. Last: `npm ci && npm test` is a test run that installs first. */
const INSTALL_RULES: RegExp[] = [
  /\b(npm|pnpm|bun)\s+(ci|install|i|add)(\s|$)/,
  /\byarn(\s+(install|add)\b|\s*$)/,
  /\b(pip|pip3|pipx)\s+install\b/,
  /\buv\s+(sync|pip\s+install|add)\b/,
  /\b(poetry|bundle|composer)\s+install\b/,
  /\bcargo\s+(install|fetch)\b/,
  /\bgo\s+(mod\s+download|install|get)\b/,
  /\b(apt|apt-get|brew|dnf)\s+install\b/,
];

/** The rule tables, highest priority first. */
const COMMAND_RULES: [TaskPurpose, RegExp[]][] = [
  ["ci", CI_RULES],
  ["deploy", DEPLOY_RULES],
  ["watch", WATCH_RULES],
  ["test", TEST_RULES],
  ["lint", LINT_RULES],
  ["format", FORMAT_RULES],
  ["build", BUILD_RULES],
  ["install", INSTALL_RULES],
];

/** `npm run check`, `pnpm check`, `yarn dev`: a script the package manager runs by name. */
const SCRIPT_CALL =
  /\b(npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?(?:--\S+\s+)*([A-Za-z0-9][\w:.-]*)/;

/** Names a package manager runs itself rather than as a script. */
const NOT_A_SCRIPT = new Set(["install", "i", "ci", "add", "remove", "exec", "x", "dlx", "run"]);

/** How deep a script may call scripts before resolution stops: `check` → `lint` → `eslint`. */
const SCRIPT_DEPTH_MAX = 3;

/** Reads the `scripts` of the `package.json` in `dir`, or null when there is none. */
export type ScriptReader = (dir: string) => Record<string, string> | null;

/** Where a command's scripts are looked up: the task's directory, and how to read them. */
export type ScriptLookup = { cwd: string | null; read: ScriptReader };

/**
 * The command as a client would read it: everything after the last `cd …&&`, without leading
 * `VAR=value` assignments or a `sudo`. A `--watch=false` is not a watch.
 */
function commandOf(command: string): string {
  let text = command.trim();
  const afterCd = text.split(/&&/).map((part) => part.trim());
  const meaningful = afterCd.filter((part) => !/^cd(\s|$)/.test(part));
  text = meaningful.join(" && ");
  text = text.replace(/^(\s*[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
  text = text.replace(/^sudo\s+(-\S+\s+)*/, "");
  return text.replace(/--watch=false\b/g, "");
}

/** The directory the command runs its scripts in: the session's, moved by a plain `cd X &&`. */
function directoryOf(command: string, cwd: string | null): string | null {
  let dir = cwd;
  for (const part of command.split(/&&/).map((p) => p.trim())) {
    const cd = part.match(/^cd\s+(['"]?)([^'"\s]+)\1\s*$/);
    if (!cd) continue;
    const target = cd[2];
    // `~` and `$VAR` would need a shell to expand: no guess, no lookup.
    if (target.startsWith("~") || target.includes("$")) return null;
    if (isAbsolute(target)) dir = target;
    else if (dir !== null) dir = join(dir, target);
    else return null;
  }
  return dir;
}

function byRules(text: string): TaskPurpose | null {
  for (const [purpose, rules] of COMMAND_RULES) {
    if (rules.some((rule) => rule.test(text))) return purpose;
  }
  return null;
}

function classify(
  command: string,
  scripts: ScriptLookup | undefined,
  depth: number,
): TaskPurpose | null {
  const text = commandOf(command);
  if (text === "") return null;
  const direct = byRules(text);
  if (direct !== null || scripts === undefined || depth >= SCRIPT_DEPTH_MAX) return direct;
  const call = text.match(SCRIPT_CALL);
  if (!call || NOT_A_SCRIPT.has(call[2])) return null;
  const dir = directoryOf(command, scripts.cwd);
  if (dir === null) return null;
  const body = scripts.read(dir)?.[call[2]];
  if (typeof body !== "string" || body.trim() === "") return null;
  // The script runs in its package's directory, whatever `cd` its body does after.
  return classify(body, { cwd: dir, read: scripts.read }, depth + 1);
}

export function taskPurpose(command: string, scripts?: ScriptLookup): TaskPurpose | null {
  return classify(command, scripts, 0);
}

/** A `package.json` larger than this is not read: a scripts table is a few KB. */
const PACKAGE_JSON_MAX_BYTES = 512 * 1024;

/**
 * A `ScriptReader` over the filesystem, cached per directory and re-read when the file's
 * mtime changes. Inside an ai-jail the adapter runs in the jail, so the path it reads is
 * the jail's view of the project. Any failure is "no scripts": a tag is a hint, never a
 * reason to fail a task.
 */
export function createPackageScriptReader(): ScriptReader {
  const cache = new Map<string, { mtimeMs: number; scripts: Record<string, string> | null }>();
  return (dir) => {
    const file = join(dir, "package.json");
    let mtimeMs: number;
    try {
      const info = statSync(file);
      if (!info.isFile() || info.size > PACKAGE_JSON_MAX_BYTES) return null;
      mtimeMs = info.mtimeMs;
    } catch {
      cache.delete(dir);
      return null;
    }
    const cached = cache.get(dir);
    if (cached && cached.mtimeMs === mtimeMs) return cached.scripts;
    let scripts: Record<string, string> | null = null;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      const table =
        parsed !== null && typeof parsed === "object"
          ? (parsed as { scripts?: unknown }).scripts
          : undefined;
      if (table !== null && typeof table === "object") {
        scripts = {};
        for (const [name, body] of Object.entries(table as Record<string, unknown>)) {
          if (typeof body === "string") scripts[name] = body;
        }
      }
    } catch {
      scripts = null;
    }
    cache.set(dir, { mtimeMs, scripts });
    return scripts;
  };
}

/** Output lines that say what a running task is doing now. Format is silent: no rule. */
const OUTPUT_RULES: [TaskPurpose, RegExp[]][] = [
  [
    "test",
    [
      /^running \d+ tests?\b/,
      /^test result: /,
      /^\s*Running (unittests|tests[/\\]|benches[/\\])/,
      /^\s*Starting \d+ tests? across/,
      /^\s*(PASS|FAIL)\s+\S/,
      /^\s*Test Files\s+\d+/,
      /^\s*Tests:?\s+\d+ (passed|failed)/,
      /^=+ test session starts =+/,
      /^collected \d+ items?/,
      /^(ok|not ok) \d+ /,
      /^--- (PASS|FAIL): /,
    ],
  ],
  [
    "lint",
    [
      /^\s*Checking \S+ v\d/,
      /^✖ \d+ problems?/,
      /^Found \d+ errors?\b/,
      /^All checks passed!$/,
      /^In \S+ line \d+:$/,
      /\bSC\d{4}\b/,
      /^\d+ issues?:?$/,
    ],
  ],
  [
    "build",
    [
      /^\s*Compiling \S+ v\d/,
      /^\s*Building \[/,
      /^\s*Finished `?(dev|release)`? profile/,
      /^\[\d+\/\d+\] (Building|Linking|Compiling)\b/,
      /^>>> Compiling source in /,
      /\bbuilt in \d+(\.\d+)?m?s\b/,
    ],
  ],
  [
    "install",
    [
      /^(added|removed|changed) \d+ packages?/,
      /^\s*(Downloading|Downloaded) (\d+ )?crates?\b/,
      /^\s*Updating crates\.io index/,
      /^\s*Installing \S+ v\d/,
      /^Collecting \S+/,
      /^Installing collected packages:/,
      /^Successfully installed /,
      /^Packages: \+\d+/,
      /^Progress: resolved \d+/,
      /^\s*Resolving dependencies/,
    ],
  ],
];

/** What the newest telling line of a task's tail says it is doing, or null. */
export function outputPurpose(lines: readonly string[]): TaskPurpose | null {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    for (const [purpose, rules] of OUTPUT_RULES) {
      if (rules.some((rule) => rule.test(line))) return purpose;
    }
  }
  return null;
}

/** How long a new reading of the output must hold before it replaces the tag. */
export const PURPOSE_SETTLE_MS = 3_000;

/** Tags the output never overrides: a CI run, a deploy and a watcher stay what they are,
 *  whatever they print while they test or build. */
const STICKY_PURPOSES: ReadonlySet<TaskPurpose> = new Set(["ci", "deploy", "watch"]);

/**
 * One running task's tag as its output changes. `observe` is called with each tail read; a
 * reading that differs from the current tag becomes a candidate, and replaces the tag once it
 * has held for `PURPOSE_SETTLE_MS`. A tail with no telling line neither confirms nor cancels
 * a candidate; a return to the current tag cancels it.
 */
export class PurposeTracker {
  private candidate: TaskPurpose | null = null;
  private since = 0;

  constructor(private current: TaskPurpose | null) {}

  get purpose(): TaskPurpose | null {
    return this.current;
  }

  observe(lines: readonly string[], now: number): TaskPurpose | null {
    if (this.current !== null && STICKY_PURPOSES.has(this.current)) return this.current;
    const seen = outputPurpose(lines);
    if (seen === null) return this.current;
    if (seen === this.current) {
      this.candidate = null;
      return this.current;
    }
    if (seen !== this.candidate) {
      this.candidate = seen;
      this.since = now;
      return this.current;
    }
    if (now - this.since >= PURPOSE_SETTLE_MS) {
      this.current = seen;
      this.candidate = null;
    }
    return this.current;
  }
}
