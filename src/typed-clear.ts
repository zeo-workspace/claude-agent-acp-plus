/**
 * Upstream #1824: a typed `/clear` (or its aliases `/reset` and `/new`) is
 * refused before it reaches Claude Code.
 *
 * Claude Code's `/clear` starts a new conversation in a new transcript, but the
 * ACP session id still names the old one and Claude Code stores no link
 * between the two. After a restart, `session/load` of that id resumes the
 * conversation from before the clear, and the client cannot tell. The command
 * list has hidden `/clear` since upstream #705; a typed one still got through.
 */
import { RequestError } from "@agentclientprotocol/sdk";
import type { SDKUserMessage, SlashCommand } from "@anthropic-ai/claude-agent-sdk";

/**
 * The name typed for Claude Code's `/clear` or one of its aliases (CLI 2.1.341
 * lists `reset` and `new`), or `undefined`.
 *
 * Claude Code runs a message as a command when its LAST block is text that
 * starts with `/name`: not after leading whitespace, and case-sensitively
 * (upstream checked each case against the CLI of SDK 0.3.341). So this reads
 * the message the prompt becomes, which ends with the text of any embedded
 * resource.
 */
export function typedClearCommand(message: SDKUserMessage): string | undefined {
  const content = message.message.content;
  const last = Array.isArray(content) ? content.at(-1) : undefined;
  return last?.type === "text" ? /^\/(clear|reset|new)(?!\S)/.exec(last.text)?.[1] : undefined;
}

/**
 * Throws -32600 for a typed `/clear`, `/reset` or `/new` that would run Claude
 * Code's own command. A user's own command of that name (one `offered` says the
 * client sees) runs instead of Claude Code's, so it goes through; `/reset`
 * beside a user's `clear` still runs Claude Code's, so it is refused.
 */
export async function refuseTypedClear(
  message: SDKUserMessage,
  supportedCommands: () => Promise<SlashCommand[]>,
  offered: (commands: readonly SlashCommand[], name: string) => boolean,
): Promise<void> {
  const clear = typedClearCommand(message);
  if (!clear || offered(await supportedCommands(), clear)) return;
  throw RequestError.invalidRequest(
    undefined,
    `/${clear} would start a new conversation that this session can't follow. Start a new session to clear the context.`,
  );
}
