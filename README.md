# ACP adapter for the Claude Agent SDK

[![npm](https://img.shields.io/npm/v/%40lucascouts%2Fclaude-agent-acp-plus)](https://www.npmjs.com/package/@lucascouts/claude-agent-acp-plus)

> A **fork** of [claude-agent-acp](https://github.com/agentclientprotocol/claude-agent-acp) that ports features from the Claude Code VS Code extension to ACP clients (like Zed, and [Zeo](https://github.com/zeo-workspace/zeo), the Zed build that ships it as its Claude agent), for a friendlier experience. Tracks upstream through v0.70.0. Requires Node.js >= 24. Built on the ACP TypeScript SDK 2.x (`@agentclientprotocol/sdk` 2.12.0, its `/unstable` entry; ACP protocol v1 on the wire) and the Claude Agent SDK 0.3.332, which bundles Claude Code 2.1.332.

Use [Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview#branding-guidelines) from [ACP-compatible](https://agentclientprotocol.com) clients!

This tool implements an ACP agent by using the official [Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview), supporting:

- Context @-mentions
- Images
- Tool calls (with permission requests)
- Following
- Edit review
- TODO lists
- Nested subagent transcripts
- Interactive (and background) terminals
- Custom [Slash commands](https://docs.anthropic.com/en/docs/claude-code/slash-commands)
- Client MCP servers
- Session-scoped long-running goals through the provider-neutral [goal extension](docs/goal-extension.md)
- Editing an earlier message in place through the unstable ACP [`session/rewind`](docs/session-rewind.md) method
- Structured errors, recovery, and warnings through the opt-in [session failure extension](docs/session-failure-extension.md)
- Tool permission presentation, editable choices, and durable effects through the [permission extension](docs/permission-extension.md)

Learn more about the [Agent Client Protocol](https://agentclientprotocol.com/).

## What this fork adds

On top of upstream, aimed at parity with the Claude Code VS Code extension:

- **Multi-select questions** — `AskUserQuestion` with `multiSelect` renders as checkboxes, and a typed custom answer keeps the boxes already ticked
- **Refusal consent dialog** — when the model refuses, the CLI's fallback prompt is shown as a dialog instead of a bare error
- **Live quota windows** — every usage window from the account's usage report, refreshed while the session is idle and shared between adapter processes
- **Background tasks** — the live set of background tasks is published to the client
- **Task feed** — every task the agent runs, with status, usage and timing, plus stop and send-to-background actions (see [Task feed](#task-feed))
- **Session notices** — live advisories sent as ACP session notices, and context compaction reported rather than inferred
- **Plan updates** — a session option, on by default, that fills the client's plan view with the agent's todo list on current models
- **Ultracode** in the effort picker, and a model picker that offers only the newest model of each family
- **Per-session account selection**, and an agent name taken from the installed package
- Permission prompts that honour the CLI's `defaultToNo` and `suppressAlwaysAllowRule`
- **Classifier denials ask instead of failing** — in `auto` mode, a call the classifier blocks becomes a permission prompt (see [Classifier denials](#classifier-denials))
- **Subagent sessions** — under the ACP subagents RFD, each subagent is its own read-only child session that can be cancelled alone (see [Subagent sessions](#subagent-sessions-acp-subagents-rfd))

### Nested subagent transcripts

ACP 1.2 has no standard subagent tool kind or nested-message relationship. Clients that can render
nested transcripts can opt in with `clientCapabilities._meta["subagent-transcript"] = true`.
The agent then forwards subagent text, thinking, and tool calls, relating nested updates to the
launching Agent/Task call through `_meta.claudeCode.parentToolUseId`. Agent/Task calls are marked
with `_meta.claudeCode.subagent = true`.

Clients that do not advertise the capability retain the legacy flattened behavior. In both modes,
the normal Agent/Task tool result is preserved as the protocol-compatible fallback.

### Subagent sessions (ACP subagents RFD)

A client that declares `clientCapabilities.subagents` (any object, `{}` included) gets each
Agent-tool subagent as a **child session** instead of nested updates. `true`, `null`, a string or
`_meta["subagent-transcript"]` are not that declaration.

- **Launch** — the parent session receives `subagent_update` with the child's `sessionId` (the SDK
  agent id), `title`, `description`, `capabilities.cancel` and `state: "running"`, then a
  `session_message` carrying the prompt the subagent was given. Both arrive before any traffic of
  the child.
- **Traffic** — the child's text, thinking, tool calls and permission requests carry the child's
  `sessionId`. The parent keeps its own Agent tool call and its result.
- **State** — `subagent_update.state` moves through `running`, `requires_action` and `idle` with a
  stop reason (`end_turn`, `cancelled`, `error`).
- **Cancel** — `session/cancel` on a child stops that subagent only: its open permission requests
  are answered as cancelled, and its siblings and parent keep running. Cancelling the parent leaves
  background subagents running.
- **Load and restart** — `session/load` replays each child under the same id, with its title and
  transcript and no state; a subagent resumed after an adapter restart keeps its id.
- **Read-only** — config changes on a child are refused, and so are `session/load`,
  `session/resume` and `session/close` of a child alone, with `-32602` (invalid params).

A client that does not declare the capability sees exactly the behaviour described above under
[Nested subagent transcripts](#nested-subagent-transcripts).

### Classifier denials

In `auto` permission mode the CLI's classifier decides alone whether a tool call may run. When it
refuses one, the agent asks the client instead of failing the call: one permission request for
that call, showing the command (or an input summary) and the classifier's reason, with three
answers:

- **Yes** — the model is told it may retry, and its next identical call in this turn runs without
  the classifier, once
- **Yes for this session** — every later identical call in this session skips the classifier
- **No** — the call fails with the classifier's reason, exactly as before

"Identical" means the same tool and the same input, except a Bash call's `description`, which the
model rewrites on retry. Neither answer is permanent: grants live in the agent's memory only, are
never written to a settings or project file, and end with the session (an unused "Yes" ends with
its turn). Cancelling the turn withdraws the request. Denials from deny rules, `dontAsk` mode,
hooks or other modes are reported as before, with no prompt.

A grant applies only while the session is in `auto` mode. In any other mode it is held, not
lost: that mode's own permission checks decide, and the grant applies again once the session is
back in `auto`. A deny rule always wins over a grant.

### Task feed

The agent's background shells, subagents, monitors and workflows are published as one table per
session, under `session_info_update._meta["_claude/tasks"]`. The `initialize` response advertises
it as `agentCapabilities._meta["_claude/tasks"] = { "version": 2 }` — or `3` for a client that
declared [subagent sessions](#subagent-sessions-acp-subagents-rfd); clients should gate on that
capability, never on the agent's name. Version 2 added `hasOutput`, `tail` and
`_claude/tasks/output`; a client that reads only version 1 fields keeps working. Version 3 adds
`childSessionId` to each subagent entry: the id of its child session, so a client can show one
row for both. Every other entry, and every byte sent to a client that did not declare the
capability, is unchanged.

Each update is a **snapshot, not a delta**: `{ "tasks": [...] }` carries every live task, so a
client replaces its list instead of merging. Each entry has `id`, `toolCallId`, `type`
(`shell` · `subagent` · …), `description`, `background`, `depth`, `status`
(`running` · `completed` · `failed` · `stopped` · `interrupted`), `startedAt` and `endedAt`
(epoch milliseconds, `endedAt` null while running), `usage` (`{ tokens, toolUses, durationMs }`
or null), `lastTool`, `summary`, `hasOutput` and `tail`. An ended task appears in exactly one snapshot with its final
status, then drops out. Progress is published at most once per second; an ending is published at
once. When the agent's stream ends, running tasks are published once as `interrupted`.
Command lines are never copied into an entry.

`hasOutput` is true when the task's output file can be read through `_claude/tasks/output`
(shell tasks only). `tail` holds the last 10 lines of a **running** shell's output, refreshed about
once a second, each line stripped of terminal escapes and control characters and cut to 240
characters (a cut line ends in `…`); it is null for every other task and once the task ends.

Three JSON-RPC methods act on a task:

- `_claude/tasks/stop` — params `{ sessionId, taskId }`, result `{}`
- `_claude/tasks/background` — params `{ sessionId, toolCallId }`, result `{ backgrounded }`;
  moves a foreground tool call's task to the background
- `_claude/tasks/output` — params `{ sessionId, taskId, maxBytes }`, result
  `{ content, totalBytes, truncated }`; the last `min(maxBytes, 1 MiB)` bytes of a shell task's
  output, starting at a line boundary when truncated. It serves only the file the feed recorded
  for that task, also after the task ended (the last 256 ended outputs per session are kept) and
  after the session's stream ended. A task with no recorded output is invalid-params (`-32602`);
  a file that is gone or no longer a regular file is an internal error (`-32603`). Its log line
  names the session, task and byte count, never the content.

An unknown session or a task that is not running is an invalid-params error (`-32602`); a session
whose stream already ended is an internal error (`-32603`).

Subagent entries can carry a short model-written progress `summary`. It is off by default, because
each summary is a model call billed to the user; set `CLAUDE_ACP_PROGRESS_SUMMARIES=1` (or `true`)
in the agent's environment to turn it on.

## Install

```bash
npm install -g @lucascouts/claude-agent-acp-plus
```

This puts `claude-agent-acp-plus` on your `PATH`. Point your ACP client at it — in Zed, an
`agent_servers` entry of `"type": "custom"` whose `command` is `claude-agent-acp-plus`.

### Which Claude Code it runs

The adapter spawns Claude Code, Anthropic's CLI, and looks for it in this order:

1. `CLAUDE_CODE_EXECUTABLE`, when set.
2. The Agent SDK's platform package (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`), which
   `npm install` fetches from Anthropic's registry as an optional dependency.
3. `claude` on `PATH` (absolute entries only) — Claude Code installed as Anthropic publishes it.

The release bundle attached to each GitHub release (the one the bentoo overlay packages) carries
only freely licensed code: **not** Claude Code and **not** `@anthropic-ai/claude-agent-sdk`, which
are Anthropic's proprietary software and not ours to redistribute. A packager fetches the SDK from
the npm registry at the version the bundle's `sdk-pin.env` names, and installs Claude Code from
Anthropic (<https://code.claude.com/docs/en/setup>; on Gentoo, `dev-util/claude-code`) at least at
the `CLAUDE_CODE_MIN_PV` it names. Claude Code older than 2.1.328 cannot take a session's MCP
servers and settings over stdin.

## Test

```bash
npm ci
npm run ci:local   # format check, lint, build, and the full test suite
```

## Contribution Policy

This project does not require a Contributor License Agreement (CLA). Instead, contributions are accepted under the following terms:

> By contributing to this project, you agree that your contributions will be licensed under the [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0). You affirm that you have the legal right to submit your work, that you are not including code you do not have rights to, and that you understand contributions are made without requiring a Contributor License Agreement (CLA).
