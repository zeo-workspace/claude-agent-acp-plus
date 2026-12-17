/**
 * What Claude Code says it applies: the `applied` part of its `get_settings`
 * answer (CLI 2.1.33x+), e.g. `{ model: "claude-fable-5-1", effort: "medium" }`.
 * It counts tiers plus does not read itself (the query's `model` option, a
 * policy) and the levels Claude Code ignores (upstream #1816, #1832).
 */

/** As `readSkippedSettings`: a CLI that never answers must not wedge a start. */
const APPLIED_SETTINGS_TIMEOUT_MS = 5_000;

export type AppliedSettings = { model?: unknown; effort?: unknown };

/** `applied` of Claude Code's `get_settings` answer, or undefined. Never rejects. */
export async function readAppliedSettings(query: object): Promise<AppliedSettings | undefined> {
  const getSettings = (query as { getSettings?: unknown }).getSettings;
  if (typeof getSettings !== "function") return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), APPLIED_SETTINGS_TIMEOUT_MS);
    });
    const response = await Promise.race([
      (getSettings as () => Promise<unknown>).call(query),
      late,
    ]);
    const applied = (response as { applied?: unknown } | null | undefined)?.applied;
    return applied && typeof applied === "object" ? (applied as AppliedSettings) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
