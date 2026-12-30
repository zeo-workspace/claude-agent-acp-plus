/**
 * Where a session's model comes from, highest first, as in Claude Code:
 *
 * 1. the client's `model` option (`_meta.claudeCode.options.model`)
 * 2. `ANTHROPIC_MODEL`
 * 3. the model of the resumed conversation
 * 4. `settings.model`, from any tier
 * 5. the default row
 *
 * Adapted from upstream claude-agent-acp #1904, #1751 and #1794, parity round
 * 30, item 315.
 */
type ModelSettings = { model?: unknown; env?: Record<string, unknown> };

/** `ANTHROPIC_MODEL`: the settings' `env` block wins over the launch
 *  environment, and an empty value there names none (upstream #1767). */
export function envModelOf(settings: ModelSettings): string | undefined {
  const model = settings.env?.ANTHROPIC_MODEL ?? process.env.ANTHROPIC_MODEL;
  return typeof model === "string" && model.trim() ? model : undefined;
}

/**
 * The model whose row `aliasResumedModelRow` renames: the resumed one, or none
 * when the pin that applies names exactly that id. A new session lists the
 * pinned id then, and a client's stored choice must still be offered. A pin in
 * another spelling (`Claude-Fable-5-1`) is listed as `fable`, so case counts.
 */
export function modelToAlias(
  resumedModel: string | undefined,
  settings: ModelSettings,
  clientModel: string | undefined,
): string | undefined {
  const pin = clientModel || envModelOf(settings) || settings.model;
  return pin === resumedModel ? undefined : resumedModel;
}
