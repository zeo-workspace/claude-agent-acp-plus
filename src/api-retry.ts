import type { SDKAPIRetryMessage } from "@anthropic-ai/claude-agent-sdk";
import type { SessionNotice } from "./session-notices.js";

/** "180s", for the waits of a request without an answer. */
export const wholeSeconds = (ms: number) => `${Math.max(1, Math.round(ms / 1000))}s`;

/** "2 h 5 min", the time from now until `unixSeconds`. */
function timeUntil(unixSeconds: number): string {
  const minutes = Math.max(1, Math.floor((unixSeconds - Date.now() / 1000) / 60));
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(" ");
}

function retryNotice(message: SDKAPIRetryMessage): SessionNotice {
  const { max_retries, error_status, no_response } = message;
  const cause =
    error_status === null
      ? "The connection to Claude failed."
      : `Claude's API answered with an error (${error_status}).`;
  return {
    severity: "warning",
    title: `${cause} Trying again, up to ${max_retries} ${max_retries === 1 ? "time" : "times"}.`,
    ...(no_response && {
      description:
        `No response after ${wholeSeconds(no_response.waited_ms)}; ` +
        `waiting up to ${wholeSeconds(no_response.retry_wait_ms)}.`,
    }),
  };
}

/**
 * The notices of a turn that waits for the API. Claude Code reports every
 * attempt, up to ten and more; a client shows each notice on its own, so a
 * wait gets one, and one more when it turns into a wait for the usage limit.
 * A wait ends when Claude answers.
 */
export class ApiRetryNotices {
  private readonly told = new Set<"retry" | "usage_limit">();

  /** The notice for `message`, or undefined when its wait was already told. */
  next(message: SDKAPIRetryMessage): SessionNotice | undefined {
    const { usage_limit, error_status, attempt } = message;
    // Claude Code settles the first of these by refreshing its token.
    if ((error_status === 401 || error_status === 403) && attempt <= 1) return undefined;
    const kind = usage_limit ? "usage_limit" : "retry";
    if (this.told.has(kind)) return undefined;
    this.told.add(kind);
    if (!usage_limit) return retryNotice(message);
    return {
      severity: "warning",
      title:
        "Your usage limit is reached. The turn goes on by itself when it resets, " +
        `in about ${timeUntil(usage_limit.resets_at)}.`,
    };
  }

  /** Takes every message of the stream: an answer to the session itself, not
   *  to one of its subagents, ends the wait. */
  observe(message: { type: string; parent_tool_use_id?: string | null }): void {
    if (message.parent_tool_use_id) return;
    if (["stream_event", "assistant", "result"].includes(message.type)) this.told.clear();
  }
}
