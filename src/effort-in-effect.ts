/**
 * Upstream #1816: the effort option shows the level Claude Code runs.
 *
 * Plus reads the initial level from the settings files itself
 * (`settings.effortLevel`), and Claude Code does not apply every level there:
 * 2.1.337 and 2.1.341 ignore a top-level `effortLevel` of the USER settings and
 * run the model's own level (it does apply the key from project settings, the
 * `settings` option, a policy and a per-model `modelSettings` entry). Its
 * `get_settings` answer names the level it applies: `applied.effort`.
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { readAppliedSettings } from "./applied-settings.js";
import { EFFORT_CONFIG_ID } from "./session-config-ids.js";

/**
 * `configOptions` whose effort option shows `applied.effort` where it showed
 * another level. "Default" stays (it names no level, and Claude Code is not
 * asked), and nothing changes when Claude Code reports no level or one the
 * option does not list.
 */
export async function withEffortInEffect(
  query: object,
  configOptions: SessionConfigOption[],
): Promise<SessionConfigOption[]> {
  const option = configOptions.find((candidate) => candidate.id === EFFORT_CONFIG_ID);
  if (option?.type !== "select" || option.currentValue === "default") return configOptions;
  const inEffect = (await readAppliedSettings(query))?.effort;
  if (inEffect === option.currentValue) return configOptions;
  if (!option.options.some((entry) => "value" in entry && entry.value === inEffect)) {
    return configOptions;
  }
  return configOptions.map((candidate) =>
    candidate === option ? { ...option, currentValue: inEffect as string } : candidate,
  );
}
