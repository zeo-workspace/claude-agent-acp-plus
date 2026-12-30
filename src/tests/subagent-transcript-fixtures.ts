/**
 * Subagent transcripts as Claude Code writes them, with the token counts of
 * each model call. Vitest-free, like `helpers.ts`. Ported from upstream's
 * tests/helpers.ts (#1923, #1926).
 */
import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

/** A transcript record of a model call that wrote `output` tokens and ended its turn. */
export function transcriptCall(id: string, output: number, extra: Record<string, unknown> = {}) {
  return {
    type: "assistant",
    uuid: randomUUID(),
    timestamp: new Date().toISOString(),
    message: {
      id,
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text: "Working" }] as Record<string, unknown>[],
      stop_reason: "end_turn",
      usage: {
        input_tokens: 2,
        output_tokens: output,
        cache_read_input_tokens: 100,
        cache_creation_input_tokens: 10,
        output_tokens_details: { thinking_tokens: 1 },
      },
    },
    ...extra,
  };
}

/** The `token_usage` update of a {@link transcriptCall}. */
export function transcriptCallUsage(output: number) {
  return {
    sessionUpdate: "token_usage" as const,
    model: "claude-haiku-5-5",
    usage: {
      totalTokens: 112 + output,
      inputTokens: 112,
      outputTokens: output,
      cachedReadTokens: 100,
      cachedWriteTokens: 10,
      thoughtTokens: 1,
    },
  };
}

/**
 * Adds `records` to the transcript of the subagent `agentId`. Appends, like
 * Claude Code, so that a reader never finds a file empty.
 */
export async function appendSubagentTranscript(
  configDir: string,
  sessionId: string,
  agentId: string,
  records: (Record<string, unknown> | string)[],
): Promise<void> {
  const project = path.join(configDir, "projects", "-project");
  const file = path.join(project, sessionId, "subagents", `agent-${agentId}.jsonl`);
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(path.join(project, `${sessionId}.jsonl`), '{"type":"user"}\n');
  for (const record of records) {
    await appendFile(file, typeof record === "string" ? record : `${JSON.stringify(record)}\n`);
  }
}
