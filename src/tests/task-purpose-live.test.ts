// Batch 4 of the 2026-11-29 proposal (ask 20): one task tag that follows the execution.
// New words (deploy, lint, format, install), package-manager scripts resolved through the
// task directory's package.json, and a running shell re-tagged by its output with hysteresis.

import { mkdtempSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "crypto";
import { describe, expect, it } from "vitest";
import { TaskFeed } from "../task-feed.js";
import {
  PURPOSE_SETTLE_MS,
  PurposeTracker,
  type ScriptReader,
  createPackageScriptReader,
  outputPurpose,
  taskPurpose,
} from "../task-purpose.js";

describe("taskPurpose — batch 4 words", () => {
  it.each([
    ["wrangler deploy", "deploy"],
    ["bun run deploy", "deploy"],
    ["npm publish --access public", "deploy"],
    ["kubectl apply -f k8s/", "deploy"],
    ["tofu apply -auto-approve", "deploy"],
    ["docker push ghcr.io/x/y:1", "deploy"],
    ["npx eslint src", "lint"],
    ["cargo clippy -p agent_ui", "lint"],
    ["cargo fmt --all -- --check", "lint"],
    ["prettier --check .", "lint"],
    ["tsc --noEmit -p .", "lint"],
    ["shellcheck scripts/*.sh", "lint"],
    ["golangci-lint run ./...", "lint"],
    ["ruff check src", "lint"],
    ["npm run lint", "lint"],
    ["cargo fmt --all", "format"],
    ["prettier --write .", "format"],
    ["ruff format src", "format"],
    ["npm run format", "format"],
    ["npm ci", "install"],
    ["pnpm install --frozen-lockfile", "install"],
    ["pip install -r requirements.txt", "install"],
    ["uv sync", "install"],
    ["cargo fetch --locked", "install"],
    ["go mod download", "install"],
  ])("%s → %s", (command, purpose) => {
    expect(taskPurpose(command)).toBe(purpose);
  });

  /** Hostile: the stronger word wins in a chain, so an install step never hides the work. */
  it("ranks deploy over build, test over install, and lint's --check over format", () => {
    expect(taskPurpose("npm run build && wrangler deploy")).toBe("deploy");
    expect(taskPurpose("npm ci && npm test")).toBe("test");
    expect(taskPurpose("npm ci && npm run build")).toBe("build");
    expect(taskPurpose("cargo fmt --check")).toBe("lint");
    expect(taskPurpose("tsc -p .")).toBe("build");
  });

  it("keeps whole words: a file or flag named like a tool is not that tool", () => {
    expect(taskPurpose("cat deploy.md")).toBeNull();
    expect(taskPurpose("echo install-notes")).toBeNull();
    expect(taskPurpose("ls ruff-cache")).toBeNull();
  });
});

describe("taskPurpose — package scripts", () => {
  const tables: Record<string, Record<string, string>> = {
    "/repo": {
      check: "npm run lint && npm run format:check",
      lint: "eslint src --ext .ts",
      dev: "npm run build && npm run start",
      build: "tsc",
      start: "node dist/index.js",
      loop: "npm run loop",
      release: "bash scripts/release.sh",
    },
    "/repo/site": { ship: "astro build && wrangler deploy" },
  };
  const read: ScriptReader = (dir) => tables[dir] ?? null;

  it.each([
    ["npm run check", "lint"],
    ["npm run dev", "build"],
    ["pnpm check", "lint"],
    ["cd site && bun run ship", "deploy"],
    ["cd /repo/site && npm run ship", "deploy"],
  ])("%s → %s", (command, purpose) => {
    expect(taskPurpose(command, { cwd: "/repo", read })).toBe(purpose);
  });

  /** Hostile: a self-calling script, an unknown name, a script that says nothing, an
   *  unexpandable `cd` and no cwd all end in no tag, never a loop or a throw. */
  it("gives up quietly on what it cannot resolve", () => {
    expect(taskPurpose("npm run loop", { cwd: "/repo", read })).toBeNull();
    expect(taskPurpose("npm run missing", { cwd: "/repo", read })).toBeNull();
    expect(taskPurpose("npm run release", { cwd: "/repo", read })).toBeNull();
    expect(taskPurpose("cd ~/x && npm run dev", { cwd: "/repo", read })).toBeNull();
    expect(taskPurpose("npm run dev", { cwd: null, read })).toBeNull();
    expect(taskPurpose("npm run dev")).toBeNull();
    // A script named like its job needs no lookup at all.
    expect(taskPurpose("npm run check")).toBe("lint");
  });

  it("reads package.json from disk, and again once it changes", () => {
    const dir = mkdtempSync(join(tmpdir(), "plus-purpose-"));
    const file = join(dir, "package.json");
    writeFileSync(file, JSON.stringify({ scripts: { go: "vitest run", n: 3 } }));
    const reader = createPackageScriptReader();
    expect(taskPurpose("npm run go", { cwd: dir, read: reader })).toBe("test");
    writeFileSync(file, JSON.stringify({ scripts: { go: "cargo build" } }));
    const later = new Date(Date.now() + 10_000);
    utimesSync(file, later, later);
    expect(taskPurpose("npm run go", { cwd: dir, read: reader })).toBe("build");
    // A broken file and a missing one are both "no scripts".
    writeFileSync(file, "{ not json");
    const later2 = new Date(Date.now() + 20_000);
    utimesSync(file, later2, later2);
    expect(reader(dir)).toBeNull();
    mkdirSync(join(dir, "empty"));
    expect(reader(join(dir, "empty"))).toBeNull();
  });
});

describe("outputPurpose", () => {
  it.each([
    [["   Compiling serde v1.0.228"], "build"],
    [["running 12 tests", "test a::b ... ok"], "test"],
    [[" Test Files  3 passed (3)"], "test"],
    [["    Checking agent_ui v0.1.0 (/w/crates/agent_ui)"], "lint"],
    [["✖ 4 problems (4 errors, 0 warnings)"], "lint"],
    [["added 312 packages, and audited 313 packages in 4s"], "install"],
    [["  Downloaded 12 crates (3.1 MB) in 0.9s"], "install"],
  ])("%j → %s", (lines, purpose) => {
    expect(outputPurpose(lines)).toBe(purpose);
  });

  it("reads the newest telling line, and nothing from silent output", () => {
    expect(outputPurpose(["   Compiling x v0.1.0", "     Running unittests src/lib.rs"])).toBe(
      "test",
    );
    expect(outputPurpose(["hello", "world"])).toBeNull();
    expect(outputPurpose([])).toBeNull();
  });
});

describe("PurposeTracker", () => {
  it("changes only after the new reading holds for the settle time", () => {
    const tracker = new PurposeTracker("test");
    const compiling = ["   Compiling agent_ui v0.1.0"];
    expect(tracker.observe(compiling, 0)).toBe("test");
    expect(tracker.observe(compiling, PURPOSE_SETTLE_MS - 1)).toBe("test");
    expect(tracker.observe(compiling, PURPOSE_SETTLE_MS)).toBe("build");
  });

  /** Hostile: a blip back to the current tag cancels the candidate, so it must hold again. */
  it("does not flicker: a return to the current reading restarts the wait", () => {
    const tracker = new PurposeTracker("test");
    tracker.observe(["   Compiling a v1.0.0"], 0);
    tracker.observe(["running 3 tests"], 1_000);
    expect(tracker.observe(["   Compiling a v1.0.0"], 3_500)).toBe("test");
    expect(tracker.observe(["   Compiling a v1.0.0"], 3_500 + PURPOSE_SETTLE_MS)).toBe("build");
  });

  it("tags an untagged task from its output, and never overrides ci, deploy or watch", () => {
    const untagged = new PurposeTracker(null);
    untagged.observe(["added 3 packages"], 0);
    expect(untagged.observe(["added 3 packages"], PURPOSE_SETTLE_MS)).toBe("install");
    for (const sticky of ["ci", "deploy", "watch"] as const) {
      const tracker = new PurposeTracker(sticky);
      tracker.observe(["running 1 test"], 0);
      expect(tracker.observe(["running 1 test"], 10 * PURPOSE_SETTLE_MS)).toBe(sticky);
    }
  });

  it("keeps a candidate across output with no telling line", () => {
    const tracker = new PurposeTracker("install");
    tracker.observe(["   Compiling a v1.0.0"], 0);
    tracker.observe(["warning: unused variable"], 1_000);
    expect(tracker.observe(["   Compiling b v1.0.0"], PURPOSE_SETTLE_MS)).toBe("build");
  });
});

function started(taskId: string, prompt: string): any {
  return {
    type: "system",
    subtype: "task_started",
    task_id: taskId,
    tool_use_id: `toolu_${taskId}`,
    description: `task ${taskId}`,
    task_type: "local_bash",
    is_backgrounded: true,
    prompt,
    uuid: randomUUID(),
    session_id: "s",
  };
}

describe("TaskFeed — the tag follows the output", () => {
  it("re-tags a running shell through its tail, publishes the change, keeps it at the end", () => {
    let now = 1_000;
    const feed = new TaskFeed(() => now, {}, "s");
    feed.onStarted(started("t1", "npm ci && npm test"));
    expect(feed.snapshot().snapshot.tasks[0].purpose).toBe("test");

    const installing = ["added 312 packages in 4s"];
    expect(feed.setTail("t1", installing, true)).toBe("progress");
    expect(feed.snapshot().snapshot.tasks[0].purpose).toBe("test");
    now += PURPOSE_SETTLE_MS;
    // Same lines as before: only the tag changed, and that alone is news.
    expect(feed.setTail("t1", installing, true)).toBe("progress");
    expect(feed.snapshot().snapshot.tasks[0].purpose).toBe("install");

    feed.onNotification({
      type: "system",
      subtype: "task_notification",
      task_id: "t1",
      status: "completed",
      summary: "done",
      output_file: "",
      uuid: randomUUID(),
      session_id: "s",
    } as any);
    const ended = feed.snapshot().snapshot.tasks[0];
    expect(ended.status).toBe("completed");
    expect(ended.purpose).toBe("install");
  });

  it("resolves an npm script through the session's package.json", () => {
    const feed = new TaskFeed(() => 0, {}, "s", {
      cwd: "/repo",
      read: (dir) => (dir === "/repo" ? { check: "eslint ." } : null),
    });
    feed.onStarted(started("t1", "npm run check"));
    expect(feed.snapshot().snapshot.tasks[0].purpose).toBe("lint");
  });

  /** Hostile: an unchanged, untelling tail is still not news — no needless publishes. */
  it("publishes nothing when neither the tail nor the tag changed", () => {
    const feed = new TaskFeed(() => 0, {}, "s");
    feed.onStarted(started("t1", "sleep 100"));
    expect(feed.setTail("t1", ["zzz"], true)).toBe("progress");
    expect(feed.setTail("t1", ["zzz"], true)).toBe("none");
  });
});
