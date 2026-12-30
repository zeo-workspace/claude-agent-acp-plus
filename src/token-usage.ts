/**
 * Token usage as the token usage RFD of ACP reports it
 * (https://agentclientprotocol.com/rfds/token-usage): a `token_usage` update
 * per model call, and a session's running total (`cumulativeUsage`). Ported
 * from upstream claude-agent-acp #1923 and #1926, parity round 30, item 313.
 */
import type { CumulativeUsage, SessionUpdate, Usage } from "@agentclientprotocol/sdk/unstable";
import type { ModelUsage, SDKAssistantMessage, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Logger } from "./acp-agent.js";
import {
  addTallies,
  modelTally,
  snapshotAfterDelta,
  snapshotFromUsage,
  tallyTotal,
  usageTally,
  type AccumulatedUsage,
} from "./session-usage.js";
import { readSubagentRecords, subagentTurnEnded, SYNTHETIC_MODEL } from "./subagent-transcript.js";
import { sleep } from "./utils.js";

/**
 * How long to wait for the last call of a subagent's run in its transcript.
 * Claude Code (2.1.327 to 2.1.357) writes it 5 to 90 ms after it reports the
 * end, as upstream measured in #1926.
 */
const TRANSCRIPT_WAIT_MS = 1000;
const TRANSCRIPT_POLL_MS = 25;

type TokenUsageUpdate = Extract<SessionUpdate, { sessionUpdate: "token_usage" }>;
type ModelCall = Pick<SDKAssistantMessage["message"], "id" | "model" | "usage">;

/** ACP counts the cached tokens as part of `inputTokens`. Claude Code counts them apart. */
function acpUsage(tally: AccumulatedUsage): Usage {
  const { inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens } = tally;
  return {
    totalTokens: tallyTotal(tally),
    inputTokens: inputTokens + cachedReadTokens + cachedWriteTokens,
    outputTokens,
    cachedReadTokens,
    cachedWriteTokens,
  };
}

function tokenUsageUpdate({ model, usage }: ModelCall): TokenUsageUpdate {
  return {
    sessionUpdate: "token_usage",
    model,
    usage: {
      ...acpUsage(usageTally(usage)),
      thoughtTokens: usage.output_tokens_details?.thinking_tokens,
    },
  };
}

/**
 * The running total of a session from a result's `modelUsage`, which also
 * counts its subagents, compactions and other internal calls, and goes on from
 * the transcript's total after a resume. Without `thoughtTokens`: Claude Code's
 * count leaves out the turns that ran on a version that did not record it.
 */
export function cumulativeUsage(
  modelUsage: Record<string, ModelUsage> | undefined,
): CumulativeUsage {
  const models = Object.entries(modelUsage ?? {}).map(
    ([model, usage]) => [model, modelTally(usage)] as const,
  );
  return {
    ...acpUsage(models.map(([, tally]) => tally).reduce(addTallies, usageTally({}))),
    models: models.map(([model, tally]) => ({ model, usage: acpUsage(tally) })),
  };
}

/** The `token_usage` updates of one session, each model call once. */
export class TokenUsageReports {
  /** A subagent's calls before it are history, such as those of a resumed session. */
  private readonly createdAt = Date.now();
  /** The main conversation's latest call. */
  private call: ModelCall | undefined;
  /** The ids of the reported subagent calls. */
  private readonly reported = new Set<string>();

  constructor(
    private readonly configDir: string,
    private readonly sessionId: string,
    private readonly logger: Logger,
  ) {}

  /**
   * The update for a call of the main conversation, when `message` ends it. The
   * counts of each `message_delta` replace the ones before. For an interrupted
   * call, Claude Code repeats the counts from the start of the call. A call that
   * did not stream (Claude Code's fallback when streaming fails) only has
   * `assistant` messages, each with the final counts.
   */
  modelCall(message: SDKMessage): TokenUsageUpdate | undefined {
    if (message.type === "assistant" && message.parent_tool_use_id === null) {
      const call = message.message;
      if (!call.usage || call.model === SYNTHETIC_MODEL || call.id === this.call?.id) {
        return undefined;
      }
      this.call = call;
      return tokenUsageUpdate(call);
    }
    if (message.type !== "stream_event" || message.parent_tool_use_id !== null) return undefined;
    const { event } = message;
    if (event.type === "message_start") {
      this.call = event.message;
    } else if (event.type === "message_delta" && this.call) {
      const { output_tokens_details } = event.usage;
      const usage = snapshotAfterDelta(snapshotFromUsage(this.call.usage), event.usage);
      this.call = { ...this.call, usage: { ...this.call.usage, ...usage, output_tokens_details } };
    } else if (event.type === "message_stop" && this.call) {
      return tokenUsageUpdate(this.call);
    }
    return undefined;
  }

  /**
   * The updates for the calls of the subagent `agentId` that no earlier update
   * reported, from its transcript, once Claude Code reports the end of its run.
   * Claude Code streams no events for a subagent, and the output count of its
   * `assistant` messages is the one from the start of the call. The transcript
   * has the final counts, except for a call that a stop interrupted. The last
   * call of a completed run can come after the end, so this then reads the
   * transcript again until it ends the turn, for at most {@link TRANSCRIPT_WAIT_MS}.
   * Empty for a subagent without a transcript.
   */
  async subagentCalls(agentId: string, status: string): Promise<TokenUsageUpdate[]> {
    const updates: TokenUsageUpdate[] = [];
    const deadline = Date.now() + TRANSCRIPT_WAIT_MS;
    const read = () => readSubagentRecords(this.configDir, this.sessionId, agentId);
    try {
      let records = await read();
      while (
        status === "completed" &&
        records &&
        !subagentTurnEnded(records) &&
        Date.now() < deadline
      ) {
        await sleep(TRANSCRIPT_POLL_MS);
        records = await read();
      }
      for (const { type, timestamp, message } of records ?? []) {
        if (type !== "assistant" || Date.parse(String(timestamp)) < this.createdAt) continue;
        // One record per content block, each with the counts of the whole call.
        const call = message as ModelCall | undefined;
        if (!call?.usage || call.model === SYNTHETIC_MODEL || this.reported.has(call.id)) continue;
        this.reported.add(call.id);
        updates.push(tokenUsageUpdate(call));
      }
    } catch (error) {
      this.logger.error(
        `Session ${this.sessionId}: cannot read the token usage of subagent ${agentId}:`,
        error,
      );
    }
    return updates;
  }
}
