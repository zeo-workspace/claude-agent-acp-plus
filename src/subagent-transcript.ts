/**
 * The stored transcript of one subagent, `<session>/subagents/agent-<agentId>.jsonl`,
 * and whether it already has the end of the run. Ported from upstream
 * claude-agent-acp `src/subagent-history.ts` and `src/subagent-status.ts`
 * (#1923, #1926), parity round 30, item 313.
 */
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { findTranscript } from "./transcript-path.js";

export type SubagentTranscriptRecord = {
  type?: unknown;
  timestamp?: unknown;
  message?: { id?: unknown; model?: unknown; stop_reason?: unknown; content?: unknown };
};

/** The model of a message that no model wrote, such as an API error. */
export const SYNTHETIC_MODEL = "<synthetic>";

/** The tool a subagent ends its run with instead of an answer. */
const HANDBACK_TOOL = "SubagentHandback";

/** What a fork's directive starts with. The parent's own call comes before it. */
const FORK_BOILERPLATE_OPEN = "<fork-boilerplate>";

/** Stop reasons after which the model continues the same turn. */
const CONTINUING_STOP_REASONS = new Set(["tool_use", "pause_turn"]);

type ContentBlock = {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  text?: unknown;
  tool_use_id?: unknown;
  is_error?: unknown;
};

function blocksOf(record: SubagentTranscriptRecord): ContentBlock[] {
  const content = record.message?.content;
  return Array.isArray(content)
    ? content.filter((block) => block && typeof block === "object")
    : [];
}

/**
 * The records of the subagent `agentId`, without the parent's records that the
 * transcript of a fork starts with. Empty while the subagent has no
 * transcript, undefined in a session that stores none.
 */
export async function readSubagentRecords(
  configDir: string,
  sessionId: string,
  agentId: string,
): Promise<SubagentTranscriptRecord[] | undefined> {
  const transcript = await findTranscript(configDir, sessionId);
  if (!transcript) return undefined;
  const directory = path.join(path.dirname(transcript), sessionId, "subagents");
  let text: string;
  try {
    text = await readFile(path.join(directory, `agent-${agentId}.jsonl`), "utf8");
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return [];
    throw error;
  }
  const records = text.split("\n").flatMap((line) => {
    try {
      const record: unknown = JSON.parse(line);
      return record && typeof record === "object" ? [record as SubagentTranscriptRecord] : [];
    } catch {
      // The empty end of the file, or a line that Claude Code is still writing.
      return [];
    }
  });
  const directive = records.findIndex(
    (record) =>
      record.type === "user" &&
      blocksOf(record).some(
        ({ type, text }) =>
          type === "text" && typeof text === "string" && text.startsWith(FORK_BOILERPLATE_OPEN),
      ),
  );
  return records.slice(directive + 1);
}

/**
 * Whether the last turn in `records` ended: with an answer after which the
 * model does not continue, with a message no model wrote, or with a hand-back
 * whose successful result is the last record.
 */
export function subagentTurnEnded(records: SubagentTranscriptRecord[]): boolean {
  const last = records.findLastIndex(({ type }) => type === "assistant" || type === "user");
  if (last < 0) return false;
  const record = records[last];
  if (record.type === "assistant") {
    const { model, stop_reason: reason } = record.message ?? {};
    return (
      model === SYNTHETIC_MODEL ||
      (typeof reason === "string" && !CONTINUING_STOP_REASONS.has(reason))
    );
  }
  const results = blocksOf(record);
  const callOf = new Map(
    records
      .flatMap(blocksOf)
      .flatMap(({ type, id, name }) => (type === "tool_use" ? [[id, name] as const] : [])),
  );
  return (
    results.length > 0 &&
    results.every(
      ({ type, is_error, tool_use_id }) =>
        type === "tool_result" && is_error !== true && callOf.get(tool_use_id) === HANDBACK_TOOL,
    )
  );
}
