/**
 * The agent's task feed: background shells, subagents, monitors and workflows,
 * folded from the SDK's task messages into the `_claude/tasks` snapshot.
 *
 * The SDK reports tasks as a stream of bookends (`task_started`,
 * `task_progress`, `task_updated`, `task_notification`) plus a level
 * (`background_tasks_changed`). Zeo needs one table it can render, so
 * `TaskFeed` keeps that table per session and renders it as a snapshot. The
 * snapshot is a LEVEL, not a stream: every publish carries every live task,
 * so a lost update is repaired by the next one, and the client replaces its
 * list instead of merging.
 *
 * An ended task appears in exactly one successful snapshot with its final
 * status, then drops out. `snapshot()` marks nothing; the publisher calls
 * `markPublished()` only after the send carrying the endings succeeded, so a
 * failed send never loses an ending.
 *
 * `TaskFeedPublisher` decides WHEN to publish: at most once per second during
 * progress, at once on an ending, and once more after a burst so the latest
 * values are not lost.
 *
 * A foreground shell task (`local_bash`, not backgrounded) is held back for
 * `FOREGROUND_SHELL_HOLD_MS`: Claude Code registers every shell command as a
 * task, so only one still running after the hold, or moved to the background,
 * is published. One that ends while held is dropped without a trace. The feed
 * stays clock-driven: the publisher's timer calls `promoteDue()`.
 *
 * Neither class ever copies a command line (`SDKTaskStartedMessage.prompt`)
 * into an entry or a log line.
 *
 * Version 2 (story 041) adds `hasOutput` and `tail`. A shell task's output
 * path — named by the Bash result while it runs, by `task_notification` when
 * it ends — is kept beside the table, never on the wire. Once an ended shell
 * task leaves the table, its path moves to a bounded registry so
 * `_claude/tasks/output` can still serve it.
 */

import { stat } from "node:fs/promises";
import type {
  SDKTaskNotificationMessage,
  SDKTaskProgressMessage,
  SDKTaskStartedMessage,
  SDKTaskUpdatedMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { readTail } from "./task-output.js";
import {
  PurposeTracker,
  type ScriptLookup,
  type TaskPurpose,
  taskPurpose,
} from "./task-purpose.js";

/** The `session_info_update._meta` key the snapshot is published under. */
export const TASKS_META_KEY = "_claude/tasks";

/** The `_claude/tasks` contract version advertised at `initialize`. Version 2
 *  adds `hasOutput`, `tail` and `_claude/tasks/output`. */
export const TASKS_CONTRACT_VERSION = 2;

/** Ended shell outputs still servable per session, most recent kept. */
export const ENDED_OUTPUTS_MAX = 256;

export type TaskStatus = "running" | "completed" | "failed" | "stopped" | "interrupted";

export type TaskUsage = { tokens: number; toolUses: number; durationMs: number };

/** One row of the snapshot — design.md's Data Models, field for field. */
export type TaskEntry = {
  id: string;
  toolCallId: string | null;
  type: string;
  description: string;
  background: boolean;
  depth: number;
  status: TaskStatus;
  startedAt: number;
  endedAt: number | null;
  usage: TaskUsage | null;
  lastTool: string | null;
  summary: string | null;
  /** True when `_claude/tasks/output` can serve this task (version 2). */
  hasOutput: boolean;
  /** A running shell's last lines, sanitized; null otherwise (version 2). */
  tail: string[] | null;
  /** The subagent's child session under the subagents RFD (version 3, story
   *  065). Never set by the feed: added at send time, so v2 bytes cannot change. */
  childSessionId?: string;
  /** What a shell task is for — ci, deploy, watch, test, lint, format, build or
   *  install — read from its command and, while it runs, its output (task-purpose.ts);
   *  the command itself never reaches the wire. Present only when a rule matched, so an
   *  untagged task's bytes are what they were (Zeo next §6.2). An ended task keeps the
   *  last value. */
  purpose?: TaskPurpose;
};

export type TasksSnapshot = { tasks: TaskEntry[] };

/** What a message did to the table; the publisher decides timing from it. */
export type TaskChange = "none" | "progress" | "terminal" | "held";

/** How long a foreground shell task is held back before it is published. */
export const FOREGROUND_SHELL_HOLD_MS = 5000;

/** How long a running background task may be missing from the level before
 *  it is ended as `interrupted`. The level and the bookends race (the level
 *  may arrive first), so a real ending gets this long to land. */
export const RECONCILE_GRACE_MS = 2_000;

/** Minimum gap between two progress publishes of one session. */
export const PUBLISH_INTERVAL_MS = 1_000;

export type TaskFeedLog = {
  /** Diagnostics nobody acts on (an unknown task id). Omitted = dropped. */
  debug?: (message: string) => void;
  /** Degraded but self-recovered (a task ended by reconciliation). */
  warn?: (message: string) => void;
};

const TASK_TYPES: Record<string, string> = {
  local_bash: "shell",
  local_agent: "subagent",
  local_workflow: "workflow",
  mcp_task: "mcp",
  monitor: "monitor",
};

function normaliseType(raw: string | undefined): string {
  if (!raw) return "shell";
  return TASK_TYPES[raw] ?? raw;
}

/**
 * The one place the SDK's ending vocabulary becomes the wire's. The same stop
 * arrives as `task_updated.patch.status = "killed"` and as
 * `task_notification.status = "stopped"`; both are `stopped`. Returns null for
 * a non-terminal status (`pending`, `running`, `paused`).
 */
export function normaliseStatus(
  status: string | undefined,
  reason?: string,
): Exclude<TaskStatus, "running"> | null {
  if (reason === "worker_restart") return "interrupted";
  switch (status) {
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "killed":
    case "stopped":
      return "stopped";
    default:
      return null;
  }
}

/** The SDK types usage as `number`; Zeo parses it as an unsigned integer and
 *  rejects the whole snapshot on one fractional or negative value. */
function wholeNumber(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function usageOf(
  usage: { total_tokens: number; tool_uses: number; duration_ms: number } | undefined,
): TaskUsage | null {
  if (!usage) return null;
  return {
    tokens: wholeNumber(usage.total_tokens),
    toolUses: wholeNumber(usage.tool_uses),
    durationMs: wholeNumber(usage.duration_ms),
  };
}

export class TaskFeed {
  private readonly tasks = new Map<string, TaskEntry>();
  /** Ended tasks whose final snapshot was sent successfully: never shown again. */
  private readonly published = new Set<string>();
  /** Ambient task ids that no tool call started: never shown, and their later
   *  messages are not news. */
  private readonly ambient = new Set<string>();
  /** task id → its current life; bumped on every start. */
  private readonly lives = new Map<string, number>();
  /** task id → the life the latest snapshot carried as ended. */
  private readonly snapshotLives = new Map<string, number>();
  /** task id → time after which a missing bookend means `interrupted`. */
  private readonly deadlines = new Map<string, number>();
  /** Foreground shell tasks not published yet: see `promoteDue`. */
  private readonly held = new Map<string, TaskEntry>();
  /** Shell task ids labelled by their tool call: a patch never relabels them. */
  private readonly toolDescribed = new Set<string>();
  /** Shell task id → its output file, while the task is in the table. */
  private readonly outputs = new Map<string, string>();
  /** Ended shell outputs that left the table, oldest first; see `ENDED_OUTPUTS_MAX`. */
  private readonly endedOutputs = new Map<string, string>();
  /** Running shell task id → its tag as the output changes it (batch 4, ask 20). */
  private readonly purposes = new Map<string, PurposeTracker>();

  /** `scripts` resolves `npm run <name>` through the session's `package.json`;
   *  omitted, a script is tagged by its name alone. */
  constructor(
    private readonly clock: () => number,
    private readonly log: TaskFeedLog = {},
    private readonly sessionId = "",
    private readonly scripts?: ScriptLookup,
  ) {}

  /**
   * `toolDescription` is the spawning tool call's own `description` input. A
   * shell task carries it when it is non-empty; otherwise the SDK's, which
   * for a shell is the command text. Other task types keep the SDK's.
   */
  onStarted(msg: SDKTaskStartedMessage, toolDescription?: string): TaskChange {
    // Claude Code marks `ambient` its own housekeeping and every live-update
    // watcher, "requested or auto-started" (SDK docs), so a Monitor the model
    // called is ambient too. Upstream #1538's rule: a task a tool call started
    // is work the operator can see and stop (`_claude/tasks/stop`), so it stays;
    // only the ambient tasks Claude Code starts by itself, which name no tool
    // call, are left out.
    if (msg.ambient && !msg.tool_use_id) {
      this.ambient.add(msg.task_id);
      return "none";
    }
    if (this.tasks.get(msg.task_id)?.status === "running" || this.held.has(msg.task_id)) {
      return "none";
    }
    const shell = msg.task_type === "local_bash";
    const fromTool = shell && typeof toolDescription === "string" && toolDescription.trim() !== "";
    if (fromTool) this.toolDescribed.add(msg.task_id);
    else this.toolDescribed.delete(msg.task_id);
    const entry: TaskEntry = {
      id: msg.task_id,
      toolCallId: msg.tool_use_id ?? null,
      type: normaliseType(msg.task_type),
      description: fromTool ? toolDescription : msg.description,
      background: msg.is_backgrounded ?? false,
      depth: msg.spawn_depth ?? 0,
      status: "running",
      startedAt: this.clock(),
      endedAt: null,
      usage: null,
      lastTool: null,
      summary: null,
      hasOutput: false,
      tail: null,
    };
    if (shell) {
      // The SDK's `prompt` is the command line; without it, the SDK's description is
      // the command for a shell unless the tool's own description replaced it.
      const command = msg.prompt ?? (fromTool ? undefined : msg.description);
      const purpose = command === undefined ? null : taskPurpose(command, this.scripts);
      if (purpose !== null) entry.purpose = purpose;
      this.purposes.set(msg.task_id, new PurposeTracker(purpose));
    }
    if (shell && msg.is_backgrounded !== true) {
      this.held.set(msg.task_id, entry);
      return "held";
    }
    this.admit(entry);
    return "progress";
  }

  /** Publishes every held shell task whose hold has run out. */
  promoteDue(): TaskChange {
    const now = this.clock();
    let change: TaskChange = "none";
    for (const [id, entry] of this.held) {
      if (entry.startedAt + FOREGROUND_SHELL_HOLD_MS > now) continue;
      this.held.delete(id);
      this.admit(entry);
      change = "progress";
    }
    return change;
  }

  /** When the earliest held shell task is due for promotion; null if none is held. */
  nextHoldDue(): number | null {
    let next: number | null = null;
    for (const entry of this.held.values()) {
      const due = entry.startedAt + FOREGROUND_SHELL_HOLD_MS;
      if (next === null || due < next) next = due;
    }
    return next;
  }

  onProgress(msg: SDKTaskProgressMessage): TaskChange {
    const heldEntry = this.held.get(msg.task_id);
    const task = heldEntry ?? this.running(msg.task_id, "task_progress");
    if (!task) return "none";
    task.usage = usageOf(msg.usage);
    task.lastTool = msg.last_tool_name ?? task.lastTool;
    task.summary = msg.summary ?? task.summary;
    // Kept for the promotion, but nobody has been shown the task yet.
    return heldEntry ? "none" : "progress";
  }

  onUpdated(msg: SDKTaskUpdatedMessage): TaskChange {
    const heldEntry = this.held.get(msg.task_id);
    if (heldEntry) {
      if (msg.patch.is_backgrounded === true) {
        // Moved to the background: published at once, then patched as usual.
        this.held.delete(msg.task_id);
        this.admit(heldEntry);
      } else {
        if (normaliseStatus(msg.patch.status)) {
          this.held.delete(msg.task_id);
          this.outputs.delete(msg.task_id);
          this.purposes.delete(msg.task_id);
        } else {
          this.patch(heldEntry, msg.patch);
        }
        return "none";
      }
    }
    const task = this.running(msg.task_id, "task_updated");
    if (!task) return "none";
    const ending = normaliseStatus(msg.patch.status);
    this.patch(task, msg.patch);
    if (ending) {
      this.end(task, ending);
      return "terminal";
    }
    return "progress";
  }

  onNotification(msg: SDKTaskNotificationMessage): TaskChange {
    // A held shell task that ends was never shown: its ending is not news.
    if (this.held.delete(msg.task_id)) {
      this.outputs.delete(msg.task_id);
      this.purposes.delete(msg.task_id);
      return "none";
    }
    const task = this.running(msg.task_id, "task_notification");
    if (!task) return "none";
    const ending = normaliseStatus(msg.status, msg.reason) ?? "completed";
    if (msg.summary) task.summary = msg.summary;
    if (task.type === "shell" && typeof msg.output_file === "string" && msg.output_file !== "") {
      this.outputs.set(task.id, msg.output_file);
    }
    const usage = usageOf(msg.usage);
    if (usage) task.usage = usage;
    this.end(task, ending);
    return "terminal";
  }

  /**
   * The SDK's level: every live background task. It never adds or ends a task
   * by itself — it may precede the `task_started` that names a task, or the
   * bookend that ends one. A running background task the level omits gets a
   * reconcile deadline; a level that lists it again clears it.
   */
  onLevel(level: { task_id: string }[]): TaskChange {
    const listed = new Set(level.map((t) => t.task_id));
    const now = this.clock();
    for (const task of this.tasks.values()) {
      if (task.status !== "running" || !task.background) continue;
      if (listed.has(task.id)) this.deadlines.delete(task.id);
      else if (!this.deadlines.has(task.id)) this.deadlines.set(task.id, now + RECONCILE_GRACE_MS);
    }
    return "none";
  }

  nextReconcileAt(): number | null {
    let next: number | null = null;
    for (const at of this.deadlines.values()) if (next === null || at < next) next = at;
    return next;
  }

  /** Ends as `interrupted` every task whose deadline passed with no bookend. */
  reconcile(now: number): TaskChange {
    let change: TaskChange = "none";
    for (const [id, at] of this.deadlines) {
      if (at > now) continue;
      const task = this.tasks.get(id);
      if (task?.status === "running") {
        this.log.warn?.(
          `[tasks/reconcile] sessionId=${this.sessionId} taskId=${id} outcome=interrupted reason=missing_from_level`,
        );
        this.end(task, "interrupted", now);
        change = "terminal";
      }
      this.deadlines.delete(id);
    }
    return change;
  }

  /**
   * The turn was cancelled (F3, proposal §5.3). Its foreground work dies with
   * it, but the CLI does not always send the closing event, and `reconcile`
   * only covers background tasks — so a foreground row stayed "running" until
   * the session ended. Running foreground tasks end as `interrupted`; a held
   * foreground shell was never shown, so it is dropped, as on a restart.
   * Background tasks outlive the turn and are left alone.
   */
  onTurnCancelled(): TaskChange {
    for (const [id, task] of this.held) {
      if (task.background) continue;
      this.held.delete(id);
      this.outputs.delete(id);
      this.purposes.delete(id);
    }
    let change: TaskChange = "none";
    for (const task of this.tasks.values()) {
      if (task.status !== "running" || task.background) continue;
      this.end(task, "interrupted");
      change = "terminal";
    }
    return change;
  }

  /** The CLI process restarted: whatever was running did not survive it. A
   *  held shell task was never shown, so it is dropped rather than ended. */
  onProcessRestart(): TaskChange {
    for (const id of this.held.keys()) {
      this.outputs.delete(id);
      this.purposes.delete(id);
    }
    this.held.clear();
    let change: TaskChange = "none";
    for (const task of this.tasks.values()) {
      if (task.status !== "running") continue;
      this.end(task, "interrupted");
      change = "terminal";
    }
    return change;
  }

  /**
   * Records the output file a Bash result named for a known shell task. Any
   * other task, or an unknown id, is ignored: only a shell writes an output
   * file, and only one the adapter recorded is ever read (R2.5).
   */
  onOutputPath(taskId: string, path: string): TaskChange {
    const task = this.tasks.get(taskId) ?? this.held.get(taskId);
    if (!task || task.type !== "shell" || task.status !== "running") {
      this.log.debug?.(
        `[tasks/feed] sessionId=${this.sessionId} taskId=${taskId} ignored=output_path`,
      );
      return "none";
    }
    this.outputs.set(taskId, path);
    return "progress";
  }

  /**
   * Sets a shell task's tail and whether its output reads. A running task
   * keeps `lines`; an ended one keeps none, so this only confirms its output.
   * Returns `"none"` when nothing changed, so an idle file publishes nothing.
   */
  setTail(taskId: string, lines: string[] | null, readable: boolean): TaskChange {
    const task = this.tasks.get(taskId);
    if (!task || task.type !== "shell") return "none";
    // An ended task's output is decided by the ending's check alone: a poller
    // tick that started before the ending and failed after it must not undo it.
    if (task.status !== "running" && !readable) return "none";
    const tail = task.status === "running" && readable ? lines : null;
    const purposeChanged = tail !== null && this.reclassify(task, tail);
    if (!purposeChanged && task.hasOutput === readable && sameLines(task.tail, tail)) {
      return "none";
    }
    task.hasOutput = readable;
    task.tail = tail === null ? null : [...tail];
    return "progress";
  }

  /**
   * The file the ending's existence check reads (R1.7), or null when there is
   * nothing to check: `taskId` must be a running shell in the table. A non-empty
   * `output_file` from the ending (the CLI's own) wins over the path the Bash result named.
   * The caller checks BEFORE folding the ending in, so the snapshot that
   * carries the ending already says whether the output can be served.
   */
  endingOutputPath(taskId: string, outputFile?: string): string | null {
    const task = this.tasks.get(taskId);
    if (!task || task.type !== "shell" || task.status !== "running") return null;
    if (typeof outputFile === "string" && outputFile !== "") return outputFile;
    return this.outputs.get(taskId) ?? null;
  }

  /** Running shell tasks with a recorded output file: the tail poller's work. */
  runningOutputs(): { taskId: string; path: string }[] {
    const work: { taskId: string; path: string }[] = [];
    for (const [taskId, path] of this.outputs) {
      const task = this.tasks.get(taskId);
      if (task?.status === "running" && task.type === "shell") work.push({ taskId, path });
    }
    return work;
  }

  /** The output file `_claude/tasks/output` may read for `taskId`, or null. */
  outputPathFor(taskId: string): string | null {
    return this.outputs.get(taskId) ?? this.endedOutputs.get(taskId) ?? null;
  }

  /** True when the feed holds `taskId` as running — the stop request's gate. */
  isRunning(taskId: string): boolean {
    return this.tasks.get(taskId)?.status === "running";
  }

  /** Running tasks plus ended tasks not yet published, oldest start first.
   *  Marks nothing: see `markPublished`. */
  snapshot(): { snapshot: TasksSnapshot; endedIds: string[] } {
    const tasks = [...this.tasks.values()]
      .filter((t) => t.status === "running" || !this.published.has(t.id))
      .sort((a, b) => a.startedAt - b.startedAt)
      .map((t) => ({
        ...t,
        usage: t.usage ? { ...t.usage } : null,
        tail: t.tail ? [...t.tail] : null,
      }));
    const endedIds = tasks.filter((t) => t.status !== "running").map((t) => t.id);
    for (const id of endedIds) this.snapshotLives.set(id, this.lives.get(id) ?? 0);
    return { snapshot: { tasks }, endedIds };
  }

  /** Called after the send carrying these endings succeeded. Their entries are
   *  dropped; the ids are remembered so a late bookend cannot resurrect them. */
  markPublished(endedIds: string[]): void {
    for (const id of endedIds) {
      // Only the life the snapshot carried: a task that started again while
      // the send was in flight is a new life the client has not seen end.
      if (this.snapshotLives.get(id) !== this.lives.get(id)) continue;
      if (this.tasks.get(id)?.status === "running") continue;
      this.snapshotLives.delete(id);
      this.published.add(id);
      this.tasks.delete(id);
      this.retireOutput(id);
    }
  }

  private running(taskId: string, kind: string): TaskEntry | undefined {
    const task = this.tasks.get(taskId);
    if (task?.status === "running") return task;
    if (!task && !this.published.has(taskId) && !this.ambient.has(taskId)) {
      this.log.debug?.(`[tasks/feed] sessionId=${this.sessionId} taskId=${taskId} ignored=${kind}`);
    }
    return undefined;
  }

  /** Puts a running entry into the table. A known id starting again is a new
   *  life of the same task — a resumed subagent is re-registered under its
   *  agent id. It replaces the ended entry, published or not: the running
   *  state supersedes an ending the client has not seen yet, and a published
   *  id must be shown again. */
  private admit(entry: TaskEntry): void {
    // A new life writes a new file: the previous life's is not this one's. A
    // held shell being promoted is the same life, and keeps the path it has.
    if (this.tasks.has(entry.id) || this.published.has(entry.id)) {
      this.outputs.delete(entry.id);
      this.endedOutputs.delete(entry.id);
    }
    this.published.delete(entry.id);
    this.lives.set(entry.id, (this.lives.get(entry.id) ?? 0) + 1);
    this.tasks.set(entry.id, entry);
  }

  /** Applies a `task_updated` patch's label and placement; a label taken from
   *  the tool call is never replaced. */
  private patch(task: TaskEntry, patch: SDKTaskUpdatedMessage["patch"]): void {
    if (patch.description !== undefined && !this.toolDescribed.has(task.id)) {
      task.description = patch.description;
    }
    if (patch.is_backgrounded !== undefined) task.background = patch.is_backgrounded;
  }

  /** Feeds a running shell's tail to its tag tracker; true when the tag changed. */
  private reclassify(task: TaskEntry, tail: string[]): boolean {
    const tracker = this.purposes.get(task.id);
    if (!tracker) return false;
    const next = tracker.observe(tail, this.clock());
    if (next === null || next === task.purpose) return false;
    task.purpose = next;
    return true;
  }

  private end(task: TaskEntry, status: Exclude<TaskStatus, "running">, at = this.clock()): void {
    task.status = status;
    this.purposes.delete(task.id);
    task.endedAt = at;
    // An ended task has no tail, and its output is claimed again only once the
    // file was checked (R1.7).
    task.tail = null;
    task.hasOutput = false;
    this.deadlines.delete(task.id);
  }

  /** Moves a task that left the table to the ended registry, newest last. */
  private retireOutput(taskId: string): void {
    const path = this.outputs.get(taskId);
    this.outputs.delete(taskId);
    if (path === undefined) return;
    this.endedOutputs.delete(taskId);
    this.endedOutputs.set(taskId, path);
    while (this.endedOutputs.size > ENDED_OUTPUTS_MAX) {
      const oldest = this.endedOutputs.keys().next().value;
      if (oldest === undefined) break;
      this.endedOutputs.delete(oldest);
    }
  }
}

function sameLines(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

export type PublisherTimers = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: any) => void;
};

const realTimers: PublisherTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

export class TaskFeedPublisher {
  private lastSendAt = Number.NEGATIVE_INFINITY;
  /** One send at a time: a snapshot taken while another is in flight would
   *  carry that one's endings again, and both would succeed. */
  private inFlight = false;
  /** A publish requested while a send was in flight; `"terminal"` skips the
   *  throttle when it runs. */
  private queued: TaskChange = "none";
  /** The trailing publish or the retry after a failed send — never both. */
  private pending: unknown = null;
  private reconcileTimer: unknown = null;
  private reconcileAt: number | null = null;
  /** Promotes held foreground shells: armed at the feed's `nextHoldDue()`. */
  private holdTimer: unknown = null;
  private holdAt: number | null = null;
  private closed = false;
  /** Set by `dispose({ flush: true })`: a publish queued behind an in-flight
   *  send still goes out once — a retirement's `interrupted` endings. */
  private flushOnSettle = false;

  constructor(
    private readonly feed: TaskFeed,
    private readonly send: (snapshot: TasksSnapshot) => Promise<void>,
    private readonly timers: PublisherTimers = realTimers,
    private readonly onSendError: (error: unknown) => void = () => {},
  ) {}

  notify(change: TaskChange): void {
    if (this.closed) return;
    if (change === "terminal") {
      this.publishNow();
    } else if (change === "progress") {
      const wait = this.lastSendAt + PUBLISH_INTERVAL_MS - this.timers.now();
      if (wait <= 0) this.publishNow();
      else if (this.pending === null) this.arm(wait);
    } else if (change === "held") {
      this.armHold();
    }
    this.armReconcile();
  }

  dispose(options: { flush?: boolean } = {}): void {
    this.closed = true;
    // A later plain dispose never cancels an earlier flush: teardownSession
    // used to dispose again after retireTaskFeed's `{ flush: true }`, and the
    // retirement's queued `interrupted` endings were dropped (F3).
    this.flushOnSettle = this.flushOnSettle || (options.flush ?? false);
    this.cancelPending();
    if (this.reconcileTimer !== null) this.timers.clearTimeout(this.reconcileTimer);
    this.reconcileTimer = null;
    this.reconcileAt = null;
    if (this.holdTimer !== null) this.timers.clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holdAt = null;
  }

  private publishNow(): void {
    this.cancelPending();
    if (this.inFlight) {
      this.queued = "terminal";
      return;
    }
    this.inFlight = true;
    this.lastSendAt = this.timers.now();
    const { snapshot, endedIds } = this.feed.snapshot();
    // The SDK message loop calls notify; nothing here may throw into it — not
    // a synchronous throw from `send`, and not a throwing error handler.
    void Promise.resolve()
      .then(() => this.send(snapshot))
      .then(
        () => {
          this.feed.markPublished(endedIds);
          this.settle();
        },
        (error) => {
          try {
            this.onSendError(error);
          } catch {
            // The retry below matters more than the log line.
          }
          this.settle();
          if (!this.closed && !this.inFlight && this.pending === null) {
            this.arm(PUBLISH_INTERVAL_MS);
          }
        },
      );
  }

  private settle(): void {
    this.inFlight = false;
    const queued = this.queued;
    this.queued = "none";
    if (queued === "none") return;
    if (!this.closed) {
      this.notify(queued);
    } else if (this.flushOnSettle) {
      // One last send, no retry: the publisher is closed.
      this.flushOnSettle = false;
      void Promise.resolve()
        .then(() => this.send(this.feed.snapshot().snapshot))
        .catch((error) => {
          try {
            this.onSendError(error);
          } catch {
            // Nothing left to arm.
          }
        });
    }
  }

  private arm(ms: number): void {
    this.pending = this.timers.setTimeout(() => {
      this.pending = null;
      if (!this.closed) this.publishNow();
    }, ms);
  }

  private cancelPending(): void {
    if (this.pending !== null) this.timers.clearTimeout(this.pending);
    this.pending = null;
  }

  /** One timer for every held shell, at the earliest due time. A held shell
   *  that ended early leaves the timer armed: it fires, promotes nothing, and
   *  re-arms for the next one still held. */
  private armHold(): void {
    const at = this.feed.nextHoldDue();
    if (at === null) return;
    if (this.holdAt !== null && this.holdAt <= at) return;
    if (this.holdTimer !== null) this.timers.clearTimeout(this.holdTimer);
    this.holdAt = at;
    this.holdTimer = this.timers.setTimeout(
      () => {
        this.holdTimer = null;
        this.holdAt = null;
        if (this.closed) return;
        // Outside the SDK loop nobody handles an error: a failed send is
        // caught in `publishNow`, and anything else thrown is reported here.
        try {
          this.notify(this.feed.promoteDue());
        } catch (error) {
          try {
            this.onSendError(error);
          } catch {
            // Re-arming matters more than the log line.
          }
        }
        if (!this.closed) this.armHold();
      },
      Math.max(0, at - this.timers.now()),
    );
  }

  private armReconcile(): void {
    const at = this.feed.nextReconcileAt();
    if (at === null || at === this.reconcileAt) return;
    if (this.reconcileTimer !== null) this.timers.clearTimeout(this.reconcileTimer);
    this.reconcileAt = at;
    this.reconcileTimer = this.timers.setTimeout(
      () => {
        this.reconcileTimer = null;
        this.reconcileAt = null;
        if (this.closed) return;
        this.notify(this.feed.reconcile(this.timers.now()));
      },
      Math.max(0, at - this.timers.now()),
    );
  }
}

/** The longest the ending's existence check may hold the SDK message loop. */
export const ENDING_CHECK_TIMEOUT_MS = 2_000;

/** How often the tail poller looks at running shells' output files (R1.4). */
export const TAIL_POLL_INTERVAL_MS = 1_000;

export type PollerTimers = {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: any) => void;
};

const realPollerTimers: PollerTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle),
};

/** A log field value with no whitespace or `=` to forge a second field. */
function field(value: string): string {
  return value.replace(/[\s=]+/g, "_");
}

function codeOf(error: unknown): string {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : "unknown";
}

/**
 * Publishes a running shell task's tail (story 041, R1.4, R1.5). One interval
 * while any shell output is known; each tick `stat`s every file and reads the
 * tail only when its size changed, shrinking included. A read error publishes
 * `tail: null, hasOutput: false` and logs once per task until the file reads
 * again. A tick never overlaps the previous one, and no rejection escapes it:
 * the interval runs outside every caller that could handle one, and Node exits
 * on an unhandled rejection.
 */
export class TailPoller {
  private interval: unknown = null;
  private busy = false;
  private closed = false;
  /** task id → the file size the last published tail was read at. */
  private readonly sizes = new Map<string, number>();
  /** Task ids whose file failed to read: logged once, until it reads again. */
  private readonly failing = new Set<string>();

  constructor(
    private readonly feed: TaskFeed,
    private readonly publisher: TaskFeedPublisher,
    private readonly timers: PollerTimers = realPollerTimers,
    private readonly readTailFn: (path: string) => Promise<string[]> = readTail,
    private readonly log: (line: string) => void = () => {},
    private readonly sessionId = "",
  ) {}

  /** Arms the interval when there is output to watch. Called after a path is recorded. */
  kick(): void {
    if (this.closed || this.interval !== null) return;
    if (this.feed.runningOutputs().length === 0) return;
    this.interval = this.timers.setInterval(() => void this.tick(), TAIL_POLL_INTERVAL_MS);
  }

  /**
   * The ending's existence check (R1.7): true when `path` reads as a regular
   * file within `ENDING_CHECK_TIMEOUT_MS`. Never rejects.
   */
  async checkOutput(path: string): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ENDING_CHECK_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        this.readTailFn(path).then(
          () => true,
          () => false,
        ),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  dispose(): void {
    this.closed = true;
    this.stop();
  }

  private stop(): void {
    if (this.interval !== null) this.timers.clearInterval(this.interval);
    this.interval = null;
  }

  private async tick(): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      const work = this.feed.runningOutputs();
      if (work.length === 0) {
        this.stop();
        this.sizes.clear();
        this.failing.clear();
        return;
      }
      for (const { taskId, path } of work) {
        if (this.closed) return;
        let lines: string[] | null = null;
        let readable = false;
        try {
          const size = (await stat(path)).size;
          if (this.sizes.get(taskId) === size) continue;
          lines = await this.readTailFn(path);
          this.sizes.set(taskId, size);
          this.failing.delete(taskId);
          readable = true;
        } catch (error) {
          this.sizes.delete(taskId);
          if (!this.failing.has(taskId)) {
            this.failing.add(taskId);
            this.log(
              `[tasks/tail] level=warn sessionId=${field(this.sessionId)} taskId=${field(taskId)} code=${field(codeOf(error))}`,
            );
          }
        }
        if (this.closed) return;
        this.publisher.notify(this.feed.setTail(taskId, lines, readable));
      }
    } catch (error) {
      this.log(
        `[tasks/tail] level=warn sessionId=${field(this.sessionId)} outcome=tick_failed code=${field(codeOf(error))}`,
      );
    } finally {
      this.busy = false;
    }
  }
}
