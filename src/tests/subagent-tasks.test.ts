/**
 * Upstream #1841: each subagent's Task* list stays in its own child session's
 * plan. Claude Code keeps one task list for all the agents of a session: the
 * TaskCreated/TaskCompleted hooks fire for a subagent's tasks too (with its
 * `agent_id`), and a TaskList result holds every agent's tasks without saying
 * whose. Without child sessions nothing changes: the parent's plan holds all.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionNotification } from "@agentclientprotocol/sdk";
import {
  agentEnded,
  agentStarted,
  agentToolUse,
  assistant,
  lastCaptured,
  type Launch,
  toolResult,
} from "./child-sessions-harness.js";
import {
  connect,
  disconnectAll,
  NESTED_CAPABILITIES,
  RFD_CAPABILITIES,
} from "./child-sessions-connection.js";
import {
  applyTaskList,
  childTaskState,
  clearTaskState,
  createTaskHook,
  type TaskState,
} from "../tools.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async () => {
  const actual = await vi.importActual<typeof import("@anthropic-ai/claude-agent-sdk")>(
    "@anthropic-ai/claude-agent-sdk",
  );
  const { capturingQuery } = await import("./child-sessions-harness.js");
  return { ...actual, query: vi.fn(capturingQuery) };
});

afterEach(disconnectAll);

const LISTER: Launch = {
  toolUseId: "toolu_01ListerLaunch",
  agentId: "c4d5e6f7a8b9c0d1",
  name: "lister",
  subagentType: "lister",
  description: "List the files",
  prompt: "List the files.",
};

const taskTool = (id: string, name: string, input: object) => ({
  type: "tool_use",
  id,
  name,
  input,
});
const LIST_BOTH = "#1 [pending] Delegate\n#2 [pending] List files";

/** The subjects of the last plan sent on `sessionId`, and every subject it ever got. */
function plansOn(updates: SessionNotification[], sessionId: string) {
  const plans = updates
    .filter((n) => n.sessionId === sessionId)
    .map((n) => n.update as any)
    .filter((u) => u.sessionUpdate === "plan" || u.sessionUpdate === "plan_update")
    .map((u) => (u.entries ?? u.plan.entries).map((e: { content: string }) => e.content));
  return { last: plans.at(-1), ever: new Set(plans.flat()) };
}

async function turnWithSubagentTasks(capabilities: Record<string, unknown>) {
  const c = await connect(capabilities);
  const s = await c.open();
  const hook = lastCaptured().options.hooks.TaskCreated[0].hooks[0];
  const response = s.prompt();
  // The parent's own task, #1.
  s.push(assistant(s.sessionId, [taskTool("toolu_tc1", "TaskCreate", { subject: "Delegate" })]));
  await hook({ hook_event_name: "TaskCreated", task_id: "1", task_subject: "Delegate" });
  s.push(toolResult(s.sessionId, "toolu_tc1", "Task #1 created successfully: Delegate"));
  // The subagent's task, #2, by its hook and its own tool call.
  s.push(assistant(s.sessionId, [agentToolUse(LISTER)]));
  s.push(agentStarted(s.sessionId, LISTER));
  s.push(
    assistant(
      s.sessionId,
      [taskTool("toolu_tc2", "TaskCreate", { subject: "List files" })],
      LISTER.toolUseId,
    ),
  );
  // Let the stream reach the child's announcement before the hook fires, as live.
  await new Promise((resolve) => setTimeout(resolve, 20));
  await hook({
    hook_event_name: "TaskCreated",
    task_id: "2",
    task_subject: "List files",
    agent_id: LISTER.agentId,
  });
  s.push(
    toolResult(
      s.sessionId,
      "toolu_tc2",
      "Task #2 created successfully: List files",
      LISTER.toolUseId,
    ),
  );
  // A TaskList, on the child and then on the parent: both hold every agent's tasks.
  s.push(assistant(s.sessionId, [taskTool("toolu_tl2", "TaskList", {})], LISTER.toolUseId));
  s.push(toolResult(s.sessionId, "toolu_tl2", LIST_BOTH, LISTER.toolUseId));
  s.push(agentEnded(s.sessionId, LISTER));
  s.push(toolResult(s.sessionId, LISTER.toolUseId, "done"));
  s.push(assistant(s.sessionId, [taskTool("toolu_tl1", "TaskList", {})]));
  s.push(toolResult(s.sessionId, "toolu_tl1", LIST_BOTH));
  s.endTurn();
  await response;
  return { updates: c.updates, sessionId: s.sessionId };
}

describe("a subagent's tasks (#1841)", () => {
  it("stay in the child's plan, out of the parent's, even after a TaskList", async () => {
    const { updates, sessionId } = await turnWithSubagentTasks(RFD_CAPABILITIES);

    const parent = plansOn(updates, sessionId);
    const child = plansOn(updates, LISTER.agentId);
    expect(parent.last).toEqual(["Delegate"]);
    expect(parent.ever.has("List files")).toBe(false);
    expect(child.last).toEqual(["List files"]);
    expect(child.ever.has("Delegate")).toBe(false);
  });

  it("all stay in the parent's plan for a client without child sessions", async () => {
    const { updates, sessionId } = await turnWithSubagentTasks(NESTED_CAPABILITIES);

    expect(plansOn(updates, sessionId).last).toEqual(["Delegate", "List files"]);
  });
});

describe("linked task lists", () => {
  const list = (...ids: string[]) => ({
    tasks: ids.map((id) => ({
      id,
      subject: `task ${id}`,
      status: "pending" as const,
      blockedBy: [],
    })),
  });

  it("gives a child only its own tasks and the root those of no child; a reset unlinks", () => {
    const root: TaskState = new Map();
    const child = childTaskState(root);
    child.set("2", { subject: "task 2", status: "pending" });

    applyTaskList(root, list("1", "2"));
    applyTaskList(child, list("1", "2"));
    expect([...root.keys()]).toEqual(["1"]);
    expect([...child.keys()]).toEqual(["2"]);

    clearTaskState(root);
    applyTaskList(root, list("1", "2"));
    expect([...root.keys()]).toEqual(["1", "2"]);
  });

  it("the hook skips a task of a subagent that has a child session", async () => {
    const taskState: TaskState = new Map();
    const hook = createTaskHook({
      taskState,
      childSession: (agentId) => (agentId === "child" ? "child" : undefined),
    });
    const created = (task_id: string, agent_id?: string) =>
      hook(
        {
          hook_event_name: "TaskCreated",
          task_id,
          task_subject: `task ${task_id}`,
          ...(agent_id ? { agent_id } : {}),
        } as any,
        undefined,
        { signal: new AbortController().signal },
      );
    await created("1");
    await created("2", "child");
    await created("3", "no-child");
    expect([...taskState.keys()]).toEqual(["1", "3"]);
  });
});
