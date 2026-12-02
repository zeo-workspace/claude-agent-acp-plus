/**
 * One quota sample per machine per interval, shared between adapter processes.
 *
 * The plan windows are a fact about an ACCOUNT, but they were fetched per
 * SESSION. On a desktop running ten Zed windows that is ten identical control
 * requests per interval for one number -- and, worse, ten samples taken at ten
 * different instants. The number genuinely moves between them (other sessions
 * consume, and old requests age out of the five-hour window), so every window
 * showed a different, individually truthful percentage. Measured 2026-09-09:
 * one instance at 15% beside two at 19%, and `five_hour` observed going
 * 0.15 -> 0.18 -> 0.15 inside two minutes with nothing prompted.
 *
 * Shortening the interval makes that WORSE, not better: it samples the moving
 * number more often. Agreement has to come from sharing the sample, not from
 * hoping the clocks line up.
 *
 * What is cached is the REPORT's two rate-limit fields, never the derived
 * windows. `AccountUsageTracker.statusFor` applies a status this session
 * measured from its own live `rate_limit_event` (R1.6), and that memory is
 * session-scoped by design -- caching the derived windows would hand one
 * session's measured `rejected` to another. Caching the raw fields lets every
 * session derive its own.
 *
 * Everything here fails soft. A cache that cannot be read or written is a cache
 * miss, never an error: the refresh it exists to cheapen must still happen.
 */

import { createHash, randomUUID } from "node:crypto";

import type { QuotaLimitsReport } from "./account-usage.js";
import { promises as fs, readFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** The two fields `windowsFrom` reads. Nothing else is cached -- the report also
 *  carries this session's cost and token totals, which are nobody else's. */
export type CachedLimits = QuotaLimitsReport;

type CacheFile = CachedLimits & { fetchedAt: number };

/**
 * Whether this session may share a sample at all.
 *
 * It may not when `ANTHROPIC_API_KEY` is set, and the reason is the measurement
 * behind R8.1 rather than caution: an API-key session reports
 * `rate_limits_available: false` and emits ZERO `_claude/rateLimit` frames. It
 * has no plan window to publish and none to gain, so the cache has nothing to do
 * for it.
 *
 * That also settles a question the first version answered badly. Two different
 * API keys can be two different accounts, so they must not share a file --
 * which the first version enforced by folding a digest of the key into the
 * filename. CodeQL flagged it (`js/insufficient-password-hash`, alert 27) and
 * was right to: the rule guards stored, verified credentials, and this was
 * neither, but "not exploitable" is the argument that ages badly. Excluding the
 * whole case is stronger than hashing it well -- the credential never reaches a
 * hash, and the behaviour is the one the wire already described.
 */
function sharingDisabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * A cache is only shareable between processes answering for the SAME account.
 *
 * With API keys excluded above, what remains to separate is the configuration
 * directory: two config scopes can be two logins, and neither should publish
 * the other's windows.
 */
function scopeKey(): string {
  // The account's own id names the file as it is, never through a hash: it is an
  // identifier, not a secret, and CodeQL reads anything taken from the login
  // file as a password (js/insufficient-password-hash, the rule behind alert
  // 27). Only a value shaped like a UUID is used, so nothing read from a file
  // can steer the path.
  const account = loggedInAccount();
  if (account !== undefined) {
    return `acct-${account.toLowerCase()}`;
  }
  const scope = [process.env.ANTHROPIC_CONFIG_DIR ?? "", process.env.CLAUDE_CONFIG_DIR ?? ""].join(
    "\0",
  );
  return createHash("sha256").update(scope).digest("hex").slice(0, 16);
}

/**
 * The account this process's login belongs to, when the configuration says so.
 *
 * The configuration directory used to stand in for the account, and stopped
 * being one: Zeo 0.41 gives every project its own `CLAUDE_CONFIG_DIR`, and kyomei
 * hands the SAME account to many of them. Keyed by directory, each project kept
 * its own sample and every session polled the account on its own -- measured
 * 2026-12-02: twelve cache files on one desktop, and the account all projects
 * had just been switched to answered `/api/oauth/usage` with 429. Keyed by
 * account, those processes share one sample per interval again, which is the
 * rate this cache was built around.
 *
 * Read on each call: a badge is rewritten in place when an account changes, and
 * the file is under a kilobyte. kyomei's badge carries `accountUuid` in
 * `.credentials.json`; a native login does not, so `.claude.json`'s
 * `oauthAccount` (written by the CLI once it fetched the profile) is the
 * second source. Neither readable means the directory scope, as before.
 */
function loggedInAccount(): string | undefined {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const credentials = dir
    ? path.join(dir, ".credentials.json")
    : path.join(os.homedir(), ".claude", ".credentials.json");
  const profile = dir ? path.join(dir, ".claude.json") : path.join(os.homedir(), ".claude.json");
  return (
    accountUuidIn(credentials, (json) => json?.claudeAiOauth?.accountUuid) ??
    accountUuidIn(profile, (json) => json?.oauthAccount?.accountUuid)
  );
}

const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function accountUuidIn(
  file: string,
  pick: (json: { [key: string]: any } | null) => unknown,
): string | undefined {
  try {
    const value = pick(JSON.parse(readFileSync(file, "utf8")));
    return typeof value === "string" && ACCOUNT_UUID.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a report carries no window at all while claiming the limits apply.
 *
 * It is what the CLI hands back when its own `/api/oauth/usage` request failed
 * (a 429 included, measured 2026-12-02): `rate_limits_available: true` and every
 * field null. That is an unmeasured account, not an unused one, so it is never
 * shared -- written to the cache it would blank every other process's bars for
 * a whole interval.
 */
export function isEmptySample(report: QuotaLimitsReport): boolean {
  if (report.rate_limits_available !== true) {
    return false;
  }
  const limits = report.rate_limits as Record<string, unknown> | null | undefined;
  if (limits === null || limits === undefined) {
    return true;
  }
  return Object.values(limits).every(
    (value) =>
      value === null || value === undefined || (Array.isArray(value) && value.length === 0),
  );
}

/**
 * How old a shared sample may be and still be used, for a given tick interval.
 *
 * Deliberately SHORTER than the interval. Equal, and whether a process re-fetches
 * on its own tick turns on sub-millisecond timing: its own sample is then exactly
 * one interval old at the boundary, so a write that landed a hair late reads as
 * fresh and the tick silently skips. Nothing breaks -- the data is still within
 * an interval -- but the behaviour stops being predictable, and a test that
 * asserts it becomes a coin toss.
 *
 * At nine tenths both cases are decided by a wide margin: a process's OWN last
 * sample is reliably stale at its next tick, and a sample another process took
 * mid-interval is reliably fresh. The account is still sampled about once per
 * interval, which is the whole point.
 */
export function sharedSampleMaxAgeMs(intervalMs: number): number {
  return Math.floor(intervalMs * 0.9);
}

/** `XDG_RUNTIME_DIR` is the right home: per-user, mode 0700, on tmpfs, and
 *  cleared at logout, so a stale sample can never outlive the desktop that
 *  produced it. `tmpdir()` is the fallback for hosts without it, where the mode
 *  on the file itself is what protects the sample. */
export function quotaCachePath(): string {
  const dir = process.env.XDG_RUNTIME_DIR || os.tmpdir();
  return path.join(dir, `claude-acp-quota-${scopeKey()}.json`);
}

/**
 * The cached sample, when it is younger than `maxAgeMs`; `null` otherwise.
 *
 * `null` is returned for every failure too -- missing file, unparseable JSON,
 * a clock that moved backwards. The caller's contract is "fetch on null", so a
 * broken cache degrades to exactly the behaviour that existed before it.
 */
export async function readFreshLimits(
  maxAgeMs: number,
  now: number = Date.now(),
): Promise<CachedLimits | null> {
  if (sharingDisabled()) {
    return null;
  }
  try {
    const raw = await fs.readFile(quotaCachePath(), "utf8");
    const parsed = JSON.parse(raw) as CacheFile;
    if (typeof parsed?.fetchedAt !== "number") {
      return null;
    }
    const age = now - parsed.fetchedAt;
    // A negative age means the writer's clock is ahead of ours. Treat it as a
    // miss rather than as infinitely fresh, which would pin every window to one
    // sample until the clocks reconciled.
    if (age < 0 || age >= maxAgeMs) {
      return null;
    }
    return {
      rate_limits_available: parsed.rate_limits_available,
      rate_limits: parsed.rate_limits,
    };
  } catch {
    return null;
  }
}

/**
 * Publish a freshly fetched sample for the other processes.
 *
 * Written to a per-pid temp file and renamed, because `rename(2)` is atomic
 * within a directory: a reader either sees the whole previous sample or the
 * whole new one, never a half-written file. Two processes racing produces two
 * fetches and one surviving sample, which is the harmless outcome -- the reads
 * are idempotent and the loser's work is simply discarded.
 */
export async function writeLimits(limits: CachedLimits, now: number = Date.now()): Promise<void> {
  if (sharingDisabled()) {
    return;
  }
  const target = quotaCachePath();
  // Unique per WRITE, not per process. One adapter process serves several
  // sessions, so a turn ending in one can coincide with another's tick: sharing
  // a temp path by pid let two writes interleave into it, and `rename` then
  // published the mixture. The corrupt file parsed as a miss, so the damage was
  // silent -- every reader simply fetched, and the cache quietly did nothing.
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  const body: CacheFile = {
    fetchedAt: now,
    rate_limits_available: limits.rate_limits_available,
    rate_limits: limits.rate_limits,
  };
  try {
    await fs.writeFile(temp, JSON.stringify(body), { mode: 0o600 });
    await fs.rename(temp, target);
  } catch {
    // A sample that could not be shared is not a failed refresh: this process
    // already has the answer and is about to publish it to its own client.
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}
