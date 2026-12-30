# Session rewind

`session/rewind` removes a user message and everything after it from a session, as the unstable ACP
[session rewind RFD](https://agentclientprotocol.com/rfds/session-rewind) defines. The session keeps
its id. A client uses it to let the user edit an earlier message: it rewinds to the cursor before
the message, then sends the new prompt.

It is the in-place counterpart of `_claude/rewind`, which answers the same wish by forking into a new
session and is unchanged. Ported from the upstream adapter (#1848, #1853), ACP v1 only: this adapter
has no ACP v2 surface, and upstream's AIR `_session/rewind` extension is not ported.

The ACP SDK dropped the method from its v1 schema in 2.16: the RFD went on in ACP v2 only. This
adapter keeps it on v1, with the same JSON, through its own types and parser
(`src/acp-v1-kept.ts`).

## Capability

- The client opts in with `clientCapabilities.session.rewind` (any non-null value, `{}` is enough)
  **together with** `clientCapabilities.session.cursors`.
- The agent has no capability of its own in `initialize`. For a client that opted in, it adds
  `rewind: {}` to the `capabilities` of each cursor the method accepts: the cursor before a user
  message (`before:<uuid>`), live and in a replay. The cursor at the end of a turn or of the
  conversation (`after:<uuid>`) keeps `fork` alone.
- Every other client gets exactly the cursors it got before this method existed, and the method is
  not found (`-32601`).

```json
{
  "sessionUpdate": "cursor_update",
  "cursorId": "before:<uuid>",
  "anchor": { "type": "agent_message", "messageId": "…", "position": "after" },
  "capabilities": {
    "fork": { "_meta": { "_claude/restoreFiles": { "version": 1 } } },
    "rewind": {}
  }
}
```

The first user message of a session has no cursor, since Claude Code has no entry before it to
resume at; neither has a prompt whose turn follows a resume without a replay. A client offers no
edit for them.

## Request

```json
{ "sessionId": "0f7c…", "cursorId": "before:<uuid of the user message>" }
```

The response is `{}`. The cut is then live and persisted: a replay, a fork, `_claude/rewind` and the
`/rewind` command all see the rewound history. The agent does these steps in order before it
answers:

1. It cancels the session's work, as `session/cancel` does. A running prompt ends with the
   `cancelled` stop reason, and queued prompts with it.
2. It writes `rewind.json`, then replaces the session's query with one that resumes the stored
   conversation at the entry before the cursor's message (`resumeSessionAt`). Claude Code cuts a
   conversation only when it resumes it. The new query has the model, mode, effort and every other
   setting as the user left them.
3. The old query is closed once the new one started, and with it every background command and
   subagent of the session. A subagent child session that still worked goes `idle` with the
   `cancelled` stop reason.
4. It sends `session_rewound` with the `cursorId`, then clears the cursors the client would
   otherwise keep (see below).

```json
{ "sessionUpdate": "session_rewound", "cursorId": "before:<uuid>" }
```

Also:

- A prompt sent while the rewind runs waits for it and runs on the rewound conversation. So do
  `session/cancel`, a mode or config option change, and the `_claude/*` requests that reach the
  query.
- Claude Code deletes nothing: the removed entries stay in the transcript as an orphan branch, and
  the agent records the cut in `<project dir>/<session id>/rewind.json`
  (`{ "resumeSessionAt": "<uuid>", "droppedPromptUuid": "<uuid>" }`). Until the next prompt writes a
  branch from the cut, every read of the session stops there and every resume passes
  `resumeSessionAt`, so the cut holds across a restart of the adapter.
- File changes are not reverted. See the next section.

## Files

`session/rewind` leaves the files as the removed turns left them. A client that wants them back
calls `_claude/restoreFiles` with the same `before:` cursor **before** `session/rewind`: the cursor
is gone afterwards, and a request naming it fails.

- The two requests exclude each other. `session/rewind` fails with `-32603` while a restore runs;
  `_claude/restoreFiles` answers `{ "status": "busy" }` while a rewind runs.
- File checkpoints survive the cut. Claude Code reads its checkpoint records from the whole
  transcript when it resumes, so after a rewind `_claude/restoreFiles` still works on the cursors
  that remain. Measured against the bundled CLI 2.1.351 with a synthetic transcript and no model
  call: `rewindFiles` restored a file to the checkpoint of a surviving message after a resume with
  `resumeSessionAt`.

## Cursors after a rewind

- The cursor of the rewind and every cursor the session announced after it are gone. A request that
  names one fails with `-32602`.
- The client drops the cursors anchored to a removed entity when it applies `session_rewound`. A
  turn that reported nothing leaves the cursor of the next turn anchored `after` an entity that
  stays. The agent clears such a cursor with a `cursor_update` whose `capabilities` is `null`,
  right after `session_rewound`.
- The cursor of the next prompt is anchored `after` the entity the client held before the removed
  message, and carries `rewind` again: a second edit works the same way.
- A compaction after a cursor was announced moves its resume point out of what Claude Code can
  resume. The client still holds the cursor with `rewind`, and a rewind to it fails with `-32602`.

## Errors

| Code     | When                                                                                                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-32601` | The client did not declare `session.rewind` together with `session.cursors`.                                                                                                                                                            |
| `-32602` | Malformed params, a subagent's child session, or a `cursorId` that is not a rewind position of the session: unknown, not a `before:` cursor, never shown to this client, removed by an earlier rewind, or before the newest compaction. |
| `-32002` | The agent does not hold the session.                                                                                                                                                                                                    |
| `-32603` | The cut did not happen, and a retry can succeed. See below.                                                                                                                                                                             |

The agent resolves the cursor after it cancelled the session's work. So a request that fails with
`-32602` for its cursor has cancelled that work, as a `session/cancel` would have. The query was not
replaced.

`-32603` means one of:

- A file restore or another rewind of the session is running, or the session has ended.
- Claude Code started a cycle on its own while the rewind ran, such as after a background task
  ended. Try again.
- The new query could not start at the cursor. The session keeps its query and `rewind.json` is put
  back as it was.
- `rewind.json` could not be written, or could not be put back after a failed rewind. In the second
  case the next load of the session applies the cut.

## Differences from upstream

- The new query starts before the old one is closed (upstream v1 closes first). A replacement that
  fails therefore leaves the session, and its background work, as they were; there is no recovery
  resume and no session loss.
- The agent waits for the old process to exit before it answers, as upstream does, and for at most
  3 seconds. A process that hangs longer can make a second rewind right after the first one fail
  with `-32603`; the conversation then stays as it was.
- Display terminals of background commands are not ended one by one; the task feed reports the end
  of the tasks that the old query held.
