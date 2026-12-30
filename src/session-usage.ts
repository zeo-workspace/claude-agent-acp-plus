/**
 * Token counts as Claude Code and the Anthropic API report them, and the two
 * shapes this adapter adds them up in. The input count never includes the
 * cached tokens here; `token-usage.ts` converts to the ACP counts.
 */
import type { ModelUsage } from "@anthropic-ai/claude-agent-sdk";

export type AccumulatedUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
};

export type UsageSnapshot = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
};

/** The counters of an API usage object, which a third-party backend can leave out. */
type ApiUsage = { [Counter in keyof UsageSnapshot]?: number | null };

export const ZERO_USAGE = Object.freeze({
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
});

/** Sum all four fields as a proxy for post-turn context occupancy: the current
 *  turn's output becomes next turn's input. Per the Anthropic API, input_tokens
 *  excludes cache tokens — cache_read and cache_creation are reported
 *  separately — so summing all four is not double-counting. */
export function totalTokens(usage: UsageSnapshot): number {
  return (
    usage.input_tokens +
    usage.output_tokens +
    usage.cache_read_input_tokens +
    usage.cache_creation_input_tokens
  );
}

/** Project a nullable API usage object into our non-null snapshot shape.
 *  Both SDK message_start and assistant message `usage` have `number | null`
 *  cache fields; we coerce absent values to 0 so `totalTokens` never hits
 *  NaN. `input_tokens`/`output_tokens` are typed `number` by the SDK but
 *  synthetic or third-party-backend stream events have been observed emitting
 *  them as null/undefined — coerce those too so a malformed upstream event
 *  can't leak NaN into the wire `used` field. Delta events have different
 *  semantics: see {@link snapshotAfterDelta}. */
export function snapshotFromUsage(usage: ApiUsage): UsageSnapshot {
  return {
    input_tokens: usage.input_tokens ?? 0,
    output_tokens: usage.output_tokens ?? 0,
    cache_read_input_tokens: usage.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: usage.cache_creation_input_tokens ?? 0,
  };
}

/** The snapshot after a `message_delta`. Per Anthropic API its usage fields are
 *  *cumulative*; nullable fields (input_tokens and the cache fields) fall back
 *  to the prior snapshot when the server omits them from this delta. Only
 *  output_tokens is guaranteed non-null. */
export function snapshotAfterDelta(
  previous: Readonly<UsageSnapshot>,
  usage: ApiUsage & { output_tokens: number },
): UsageSnapshot {
  return {
    input_tokens: usage.input_tokens ?? previous.input_tokens,
    output_tokens: usage.output_tokens,
    cache_read_input_tokens: usage.cache_read_input_tokens ?? previous.cache_read_input_tokens,
    cache_creation_input_tokens:
      usage.cache_creation_input_tokens ?? previous.cache_creation_input_tokens,
  };
}

/** Sum a tally's four counters. */
export function tallyTotal(usage: AccumulatedUsage): number {
  return usage.inputTokens + usage.outputTokens + usage.cachedReadTokens + usage.cachedWriteTokens;
}

/** Project an API usage object into our tally shape. */
export function usageTally(usage: ApiUsage): AccumulatedUsage {
  return {
    inputTokens: finiteCount(usage.input_tokens),
    outputTokens: finiteCount(usage.output_tokens),
    cachedReadTokens: finiteCount(usage.cache_read_input_tokens),
    cachedWriteTokens: finiteCount(usage.cache_creation_input_tokens),
  };
}

/** Project one row of `result.modelUsage` into our tally shape. */
export function modelTally(usage: Partial<ModelUsage> | undefined): AccumulatedUsage {
  return {
    inputTokens: finiteCount(usage?.inputTokens),
    outputTokens: finiteCount(usage?.outputTokens),
    cachedReadTokens: finiteCount(usage?.cacheReadInputTokens),
    cachedWriteTokens: finiteCount(usage?.cacheCreationInputTokens),
  };
}

export function addTallies(a: AccumulatedUsage, b: AccumulatedUsage): AccumulatedUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedReadTokens: a.cachedReadTokens + b.cachedReadTokens,
    cachedWriteTokens: a.cachedWriteTokens + b.cachedWriteTokens,
  };
}

/** A missing or NaN counter must not reach the wire: `JSON.stringify` writes NaN as `null`. */
function finiteCount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
