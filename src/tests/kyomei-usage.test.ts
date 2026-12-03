import { describe, it, expect } from "vitest";
import * as os from "node:os";
import * as path from "node:path";

import { promises as fsp } from "node:fs";

import {
  holdsKyomeiBadge,
  kyomeiLimitsFor,
  readKyomeiLimits,
  sessionConfigDir,
} from "../kyomei-usage.js";

/**
 * Usage bars from kyomei (2026-12-03).
 *
 * Contract: when kyomei delivers this session's login, kyomei is the one reader
 * of the account's usage and the adapter takes its numbers from `kyomei list
 * --json` -- a local read -- instead of asking the CLI, whose every request
 * spends the endpoint's ~30 reads an hour on the same token. On 2026-12-03 eight
 * sessions doing that left kyomei with http-429 on the account they shared.
 * Anything else -- a native login, no kyomei, a kyomei that fails -- answers
 * `null`, and the caller keeps the CLI path it had.
 */

const listJSON = {
  schemaVersion: 1,
  activeAccountNumber: 1,
  accounts: [
    {
      number: 1,
      deliveries: ["/home/op/.local/share/zeo/projects/p-1/claude"],
      usage: {
        windows: [
          { name: "five_hour", percent: 42, resetsAt: "2026-12-03T20:00:00Z" },
          { name: "seven_day", percent: 26, resetsAt: "2026-12-10T08:00:00Z" },
          { name: "seven_day_opus", percent: 3 },
          { name: "model:Fable", percent: 0, resetsAt: "2026-12-10T08:00:00Z" },
        ],
        extra: { used: 12.5, limit: 50, percent: 25 },
        readAt: "2026-12-03T17:14:00Z",
      },
    },
    { number: 2, deliveries: ["/home/op/.local/share/zeo/projects/q-2/claude"] },
  ],
};

describe("kyomeiLimitsFor", () => {
  it("turns the delivered account's windows into the report the bars read", () => {
    const got = kyomeiLimitsFor(listJSON, "/home/op/.local/share/zeo/projects/p-1/claude/");
    expect(got).toEqual({
      kind: "managed",
      report: {
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 42, resets_at: "2026-12-03T20:00:00Z" },
          seven_day: { utilization: 26, resets_at: "2026-12-10T08:00:00Z" },
          seven_day_opus: { utilization: 3, resets_at: null },
          model_scoped: [
            { display_name: "Fable", utilization: 0, resets_at: "2026-12-10T08:00:00Z" },
          ],
          extra_usage: { is_enabled: true, monthly_limit: 50, used_credits: 12.5, utilization: 25 },
        },
      },
    });
  });

  it("says managed-but-unread for a kyomei folder whose account has no reading yet", () => {
    // Never a reason to ask the CLI: that request is the load this exists to remove.
    expect(kyomeiLimitsFor(listJSON, "/home/op/.local/share/zeo/projects/q-2/claude")).toEqual({
      kind: "unread",
    });
  });

  it("answers null for a folder kyomei does not deliver, and for a payload it cannot read", () => {
    expect(kyomeiLimitsFor(listJSON, "/somewhere/else/claude")).toBeNull();
    expect(kyomeiLimitsFor({ schemaVersion: 2, accounts: [] }, "/x")).toBeNull();
    expect(kyomeiLimitsFor("not json", "/x")).toBeNull();
    expect(kyomeiLimitsFor({ schemaVersion: 1, accounts: [{ number: "1" }] }, "/x")).toBeNull();
  });
});

describe("readKyomeiLimits", () => {
  it("runs `kyomei list --json` and reads its answer", async () => {
    const calls: string[][] = [];
    const got = await readKyomeiLimits(
      "/home/op/.local/share/zeo/projects/p-1/claude",
      async (args) => {
        calls.push(args);
        return JSON.stringify(listJSON);
      },
      () => true,
    );
    expect(calls).toEqual([["list", "--json"]]);
    expect(got?.kind).toBe("managed");
  });

  it("answers null when kyomei is missing or fails, so the caller keeps the CLI path", async () => {
    const missing = await readKyomeiLimits(
      "/x",
      async () => {
        throw Object.assign(new Error("spawn kyomei ENOENT"), { code: "ENOENT" });
      },
      () => true,
    );
    expect(missing).toBeNull();
    expect(
      await readKyomeiLimits(
        "/x",
        async () => "{",
        () => true,
      ),
    ).toBeNull();
  });
});

describe("sessionConfigDir", () => {
  it("is CLAUDE_CONFIG_DIR when set, the host's ~/.claude otherwise", () => {
    expect(sessionConfigDir({ CLAUDE_CONFIG_DIR: "/p/claude" })).toBe("/p/claude");
    expect(sessionConfigDir({})).toBe(path.join(os.homedir(), ".claude"));
  });
});

describe("holdsKyomeiBadge", () => {
  it("is true only for credentials with an access token and no refresh token", async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "kyomei-badge-"));
    const write = (oauth: unknown) =>
      fsp.writeFile(path.join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: oauth }));
    try {
      expect(holdsKyomeiBadge(dir)).toBe(false); // no file
      await write({ accessToken: "a", refreshToken: "r" });
      expect(holdsKyomeiBadge(dir)).toBe(false);
      await write({ accessToken: "a" });
      expect(holdsKyomeiBadge(dir)).toBe(true);
      await fsp.writeFile(path.join(dir, ".credentials.json"), "{");
      expect(holdsKyomeiBadge(dir)).toBe(false);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
