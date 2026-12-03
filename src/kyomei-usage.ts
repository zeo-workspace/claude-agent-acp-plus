/**
 * Usage bars from kyomei, for a session whose login kyomei delivers.
 *
 * kyomei (a credential keyring, `app-crypt/kyomei`) hands one account's access
 * token to many configuration directories -- Zeo gives each project its own. The
 * usage endpoint allows ~30 reads an hour per identity (claude-swap measured it,
 * `poll_policy.py`), and every `usage_EXPERIMENTAL...` call costs the CLI one of
 * them on that same token. Measured 2026-12-03: eight sessions on one account,
 * each asking every 30 s and at every turn's end, left kyomei's own reads of it
 * at http-429 while claude-swap, on a login of its own, read it fine.
 *
 * So for a kyomei folder kyomei is the one reader: it polls the account every
 * 3 minutes while a Claude Code runs on it (kyomei >= 0.5.1), and this module
 * reads its cache through `kyomei list --json` -- a local read, no network.
 * Anything else answers `null` and the caller keeps the CLI path.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";

import type { QuotaLimitsReport } from "./account-usage.js";

const execFileAsync = promisify(execFile);

/** What kyomei says about this session's folder.
 *  `unread`: kyomei delivers it, but has no reading of the account yet -- the
 *  caller publishes nothing rather than asking the CLI, which is the very load
 *  this module removes. */
export type KyomeiLimits = { kind: "managed"; report: QuotaLimitsReport } | { kind: "unread" };

/** Runs kyomei with `args` and resolves its stdout. A parameter so tests never
 *  spawn a binary. */
export type KyomeiRunner = (args: string[]) => Promise<string>;

/** The `list --json` contract version this reader understands (kyomei's
 *  `schemaVersion`); another one is treated as no kyomei at all. */
const SCHEMA_VERSION = 1;

/** A local read of a small file; anything slower is a stuck process, and the
 *  bars are not worth waiting on. */
const KYOMEI_TIMEOUT_MS = 5_000;

const PLAN_WINDOWS = new Set([
  "five_hour",
  "seven_day",
  "seven_day_oauth_apps",
  "seven_day_opus",
  "seven_day_sonnet",
]);
const MODEL_PREFIX = "model:";

/** The configuration directory this process's Claude Code reads its login from:
 *  the same rule as kyomei's (`CLAUDE_CONFIG_DIR`, else `~/.claude`). */
export function sessionConfigDir(env: typeof process.env = process.env): string {
  return env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}

/** Whether `configDir` holds a kyomei badge: an access token with no refresh
 *  token, which is what kyomei delivers (the refresh token never leaves its
 *  vault) and what a native `claude` login never is. The gate that keeps a
 *  native login from spawning kyomei at every turn's end. */
export function holdsKyomeiBadge(configDir: string): boolean {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(configDir, ".credentials.json"), "utf8"),
    );
    const oauth = isRecord(parsed) ? parsed.claudeAiOauth : undefined;
    return (
      isRecord(oauth) && typeof oauth.accessToken === "string" && oauth.refreshToken === undefined
    );
  } catch {
    return false;
  }
}

/** `kyomei` from `KYOMEI_BIN`, else PATH; never through a shell. */
export const runKyomei: KyomeiRunner = async (args) => {
  const { stdout } = await execFileAsync(process.env.KYOMEI_BIN || "kyomei", args, {
    timeout: KYOMEI_TIMEOUT_MS,
    maxBuffer: 1 << 20,
  });
  return stdout;
};

/** kyomei's answer for `configDir`, or `null` when the folder holds no kyomei
 *  badge, kyomei is missing or fails, or it does not deliver that folder.
 *  `badge` is a parameter for the tests of the parsing alone. Never rejects. */
export async function readKyomeiLimits(
  configDir: string,
  run: KyomeiRunner = runKyomei,
  badge: (dir: string) => boolean = holdsKyomeiBadge,
): Promise<KyomeiLimits | null> {
  if (!badge(configDir)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await run(["list", "--json"]));
  } catch {
    return null;
  }
  return kyomeiLimitsFor(parsed, configDir);
}

type KyomeiWindow = { name: string; percent: number; resetsAt?: string };

/** The report the bars read, built from a `kyomei list --json` payload for the
 *  account delivered to `configDir`. Validates as it goes: the payload is another
 *  program's output, and any shape it does not expect means `null`. */
export function kyomeiLimitsFor(payload: unknown, configDir: string): KyomeiLimits | null {
  if (
    !isRecord(payload) ||
    payload.schemaVersion !== SCHEMA_VERSION ||
    !Array.isArray(payload.accounts)
  ) {
    return null;
  }
  const wanted = path.resolve(configDir);
  const account = payload.accounts.find(
    (a: unknown) =>
      isRecord(a) &&
      typeof a.number === "number" &&
      Array.isArray(a.deliveries) &&
      a.deliveries.some((d: unknown) => typeof d === "string" && path.resolve(d) === wanted),
  );
  if (!isRecord(account)) {
    return null;
  }
  const usage = account.usage;
  if (!isRecord(usage) || !Array.isArray(usage.windows) || typeof usage.readAt !== "string") {
    return { kind: "unread" };
  }

  const limits: NonNullable<QuotaLimitsReport["rate_limits"]> = {};
  const modelScoped: NonNullable<typeof limits.model_scoped> = [];
  for (const w of usage.windows) {
    if (!isWindow(w)) {
      continue;
    }
    const entry = { utilization: w.percent, resets_at: w.resetsAt ?? null };
    if (PLAN_WINDOWS.has(w.name)) {
      (limits as Record<string, unknown>)[w.name] = entry;
    } else if (w.name.startsWith(MODEL_PREFIX)) {
      modelScoped.push({ display_name: w.name.slice(MODEL_PREFIX.length), ...entry });
    }
  }
  if (modelScoped.length > 0) {
    limits.model_scoped = modelScoped;
  }
  const extra = usage.extra;
  if (isRecord(extra) && typeof extra.percent === "number") {
    limits.extra_usage = {
      is_enabled: true,
      monthly_limit: typeof extra.limit === "number" ? extra.limit : null,
      used_credits: typeof extra.used === "number" ? extra.used : null,
      utilization: extra.percent,
    };
  }
  return { kind: "managed", report: { rate_limits_available: true, rate_limits: limits } };
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWindow(value: unknown): value is KyomeiWindow {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.percent === "number" &&
    Number.isFinite(value.percent) &&
    (value.resetsAt === undefined || typeof value.resetsAt === "string")
  );
}
