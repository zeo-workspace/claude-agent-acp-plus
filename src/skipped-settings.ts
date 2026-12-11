import { RequestError } from "@agentclientprotocol/sdk/unstable";
import type { SDKSettingsParseError } from "@anthropic-ai/claude-agent-sdk";

/**
 * How long a session start waits for `get_settings`. Measured on CLI 2.1.341
 * (parity round 27): it answers ~3 ms after `initializationResult()`, before
 * any turn. The bound keeps a CLI that never answers from wedging the start
 * (the issue #680 class); such a CLI is let through, as before this check.
 */
const SKIPPED_SETTINGS_TIMEOUT_MS = 5_000;

/**
 * The settings files Claude Code skipped because they were invalid, read from
 * `Query.getSettings().errors` (SDK 0.3.326+). Structural and never rejecting:
 * an SDK without the method, a failed or late request, or a response without
 * `errors` all read as "none skipped".
 */
export async function readSkippedSettings(
  query: unknown,
  onError?: (error: unknown) => void,
): Promise<SDKSettingsParseError[]> {
  const getSettings = (query as { getSettings?: unknown } | null | undefined)?.getSettings;
  if (typeof getSettings !== "function") return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), SKIPPED_SETTINGS_TIMEOUT_MS);
    });
    const response = await Promise.race([
      (getSettings as () => Promise<unknown>).call(query),
      late,
    ]);
    const errors = (response as { errors?: unknown } | null | undefined)?.errors;
    return Array.isArray(errors) ? (errors as SDKSettingsParseError[]) : [];
  } catch (error) {
    onError?.(error);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Throws the ACP error for a session whose settings files Claude Code skipped,
 * and does nothing for an empty list. A skipped file's permission rules,
 * sandbox and hooks do not apply, so the session does not start: e.g. "Claude
 * Code skipped the invalid settings file /home/u/.claude/settings.json (Invalid
 * or malformed JSON), so its permission rules, sandbox settings and hooks would
 * not apply. Fix the file and start the session again."
 *
 * Ported from upstream claude-agent-acp #1719 (`src/startup-failure.ts`),
 * parity round 27, item 245.
 */
export function rejectSkippedSettings(errors: SDKSettingsParseError[]): void {
  if (errors.length === 0) return;
  const skipped = errors.map(describeSkippedFile).join("; ");
  const message =
    errors.length === 1
      ? `Claude Code skipped ${skipped}, so its permission rules, sandbox settings and hooks would not apply. Fix the file and start the session again.`
      : `Claude Code skipped ${skipped}, so their permission rules, sandbox settings and hooks would not apply. Fix the files and start the session again.`;
  throw RequestError.internalError({ settingsErrors: errors }, message);
}

/** E.g. `the invalid settings file /home/u/.claude/settings.json (permissions.deny: Expected array)`. */
function describeSkippedFile(error: SDKSettingsParseError): string {
  const name =
    error.file === undefined
      ? "an invalid settings file"
      : `the invalid settings file ${error.file}`;
  const detail = error.path === "" ? error.message : `${error.path}: ${error.message}`;
  return `${name} (${detail})`;
}
