import {
  RequestError,
  type SessionConfigOption,
  type SessionModeState,
  type SessionNotification,
  type SetSessionModeRequest,
  type SetSessionModeResponse,
} from "@agentclientprotocol/sdk/unstable";
import type {
  ModelInfo,
  PermissionMode,
  PermissionResult,
  Query,
} from "@anthropic-ai/claude-agent-sdk";
import { ALLOW_BYPASS } from "./permissions/modes.js";
import {
  noticeOrTranscriptUpdate,
  noticeTranscriptText,
  sentenceCase,
  type SessionNotice,
} from "./session-notices.js";

export const MODE_CONFIG_ID = "mode";
export const AUTO_MODE_FALLBACK: PermissionMode = "acceptEdits";

/** Reads on after the bold label in the transcript line; capitalized when it
 *  stands alone as a notice description. */
const AUTO_MODE_FALLBACK_REASON =
  "the selected model does not support Auto mode; using Accept edits instead.";
const AUTO_MODE_FALLBACK_NOTICE: SessionNotice = {
  severity: "warning",
  title: "Auto mode unavailable",
  description: sentenceCase(AUTO_MODE_FALLBACK_REASON),
};

export type SessionMode = {
  query: Pick<Query, "setPermissionMode">;
  queryClosed?: boolean;
  modes: SessionModeState;
  models: { currentModelId: string };
  modelInfos: ModelInfo[];
  /** Prevents the model-specific Auto fallback from spamming the transcript. */
  autoModeFallbackWarningShown?: boolean;
  /** Initial mode fallback is reported after session/new, on the first prompt. */
  autoModeFallbackWarningPending?: boolean;
  /** The mode the session left when it entered plan mode, if it is in plan. */
  prePlanMode?: string;
};

export type SessionModeManagerOptions<S extends SessionMode> = {
  getSession(sessionId: string): S | undefined;
  sessionEndedMessage: string;
  updateConfigOption(sessionId: string, configId: string, value: string): Promise<void>;
  sessionUpdate(params: SessionNotification): Promise<void>;
  /** Whether the client can present `notice` updates; the fallback warning
   *  is a transcript line otherwise. Read per call: capabilities are only
   *  known after `initialize`. */
  supportsNotices?(): boolean;
  logError(...args: unknown[]): void;
};

type ModeConfigSession = SessionMode & {
  configOptions: SessionConfigOption[];
};

type InitializeSessionModeParams = {
  query: Pick<Query, "setPermissionMode">;
  requestedMode: PermissionMode;
  currentModelInfo?: ModelInfo;
  currentModelId: string;
  /** Per-session bypass permission (see `sessionAllowsBypass`). Defaults to the
   *  process-wide root check when a caller has no settings to consult. */
  allowBypass?: boolean;
};

/** Owns session-mode policy and the ACP/SDK synchronization it requires. */
export class SessionModeManager<S extends SessionMode> {
  constructor(private readonly options: SessionModeManagerOptions<S>) {}

  async initialize({
    query,
    requestedMode,
    currentModelInfo,
    currentModelId,
    allowBypass = ALLOW_BYPASS,
  }: InitializeSessionModeParams): Promise<{
    modes: SessionModeState;
    autoModeFallbackWarningPending: boolean;
  }> {
    const availableModes = this.buildAvailableModes(allowBypass);
    let effectiveMode = requestedMode;
    let autoModeFallbackWarningPending = false;

    if (
      effectiveMode === "auto" &&
      currentModelInfo !== undefined &&
      currentModelInfo.supportsAutoMode !== true
    ) {
      this.options.logError(
        `permissions.defaultMode "auto" is not available for model ` +
          `"${currentModelId}"; falling back to "${AUTO_MODE_FALLBACK}".`,
      );
      effectiveMode = AUTO_MODE_FALLBACK;
      autoModeFallbackWarningPending = true;
      await this.trySyncMode(query, effectiveMode, "Failed to sync clamped permissionMode to SDK:");
    } else if (!this.isAvailable(availableModes, effectiveMode)) {
      this.options.logError(
        `permissions.defaultMode "${effectiveMode}" is not available in ` +
          `this session; falling back to "default".`,
      );
      effectiveMode = "default";
      await this.trySyncMode(query, effectiveMode, "Failed to sync clamped permissionMode to SDK:");
    }

    return {
      modes: { currentModeId: effectiveMode, availableModes },
      autoModeFallbackWarningPending,
    };
  }

  static configOption(modes: SessionModeState): SessionConfigOption {
    return {
      id: MODE_CONFIG_ID,
      name: "Mode",
      description: "Session permission mode",
      category: "mode",
      type: "select",
      currentValue: modes.currentModeId,
      options: modes.availableModes.map((mode) => ({
        value: mode.id,
        name: mode.name,
        description: mode.description,
        _meta: mode._meta,
      })),
    };
  }

  syncConfig(session: ModeConfigSession, mode: string): void {
    const previousMode = session.modes.currentModeId;
    if (mode !== "plan") {
      session.prePlanMode = undefined;
    } else if (previousMode !== "plan") {
      session.prePlanMode = previousMode;
    }
    session.modes = { ...session.modes, currentModeId: mode };
    session.configOptions = session.configOptions.map((option) =>
      option.id === MODE_CONFIG_ID && typeof option.currentValue === "string"
        ? { ...option, currentValue: mode }
        : option,
    );
  }

  availableModeIds(modes: SessionModeState): string[] {
    return modes.availableModes.map((mode) => mode.id);
  }

  effectiveMode(session: SessionMode, requestedMode: PermissionMode): PermissionMode {
    return requestedMode === "auto" && this.isAutoUnavailable(session)
      ? AUTO_MODE_FALLBACK
      : requestedMode;
  }

  applyPermissionFallback(
    session: SessionMode,
    permissionResult: PermissionResult,
  ): { permissionResult: PermissionResult; fallbackApplied: boolean } {
    const fallbackApplied =
      this.isAutoUnavailable(session) &&
      permissionResult.behavior === "allow" &&
      permissionResult.updatedPermissions?.some(
        (update) => update.type === "setMode" && update.mode === "auto",
      ) === true;
    if (!fallbackApplied || permissionResult.behavior !== "allow") {
      return { permissionResult, fallbackApplied: false };
    }

    return {
      permissionResult: {
        ...permissionResult,
        updatedPermissions: permissionResult.updatedPermissions?.map((update) =>
          update.type === "setMode" && update.mode === "auto"
            ? { ...update, mode: AUTO_MODE_FALLBACK }
            : update,
        ),
      },
      fallbackApplied: true,
    };
  }

  /** Reconcile mode after a model switch. The caller rebuilds config options
   * before publishing the returned state change. */
  async reconcileForModel(session: SessionMode, model: ModelInfo | undefined) {
    if (
      session.modes.currentModeId !== "auto" ||
      model === undefined ||
      model.supportsAutoMode === true
    ) {
      return false;
    }

    session.modes = {
      availableModes: session.modes.availableModes,
      currentModeId: AUTO_MODE_FALLBACK,
    };
    await this.trySyncMode(
      session.query,
      AUTO_MODE_FALLBACK,
      `Failed to sync permissionMode to "${AUTO_MODE_FALLBACK}" after model switch invalidated "auto":`,
    );
    return true;
  }

  async selectMode(sessionId: string, modeId: string): Promise<PermissionMode> {
    const session = this.requireOpenSession(sessionId);
    const requestedMode = this.parseMode(modeId);
    if (!this.isAvailable(session.modes.availableModes, requestedMode)) {
      throw new Error(`Mode ${modeId} is not available in this session`);
    }

    const askedMode = this.effectiveMode(session, requestedMode);
    let effectiveMode = askedMode;
    try {
      // SDK 0.3.332: the answer names the mode now in effect, which can differ from the one asked
      // for. Record that one, so the client never shows a mode stricter or looser than the one in
      // force; `undefined` (no mode named) leaves the asked mode as the best guess.
      const applied = await session.query.setPermissionMode(askedMode);
      if (applied?.mode !== undefined && applied.mode !== askedMode) {
        this.options.logError(
          `[session/mode] sessionId=${sessionId} event=mode-differs asked=${askedMode} inEffect=${applied.mode}`,
          undefined,
        );
        effectiveMode = applied.mode;
      }
    } catch (error) {
      if (error instanceof Error) {
        if (!error.message) error.message = "Invalid Mode";
        throw error;
      }
      // eslint-disable-next-line preserve-caught-error
      throw new Error("Invalid Mode");
    }

    if (askedMode !== requestedMode) {
      await this.publishFallbackWarning(sessionId, session);
    }
    return effectiveMode;
  }

  async setSessionMode(params: SetSessionModeRequest): Promise<SetSessionModeResponse> {
    const effectiveMode = await this.selectMode(params.sessionId, params.modeId);
    if (effectiveMode !== params.modeId) {
      await this.publishCurrent(params.sessionId, effectiveMode);
    }
    await this.options.updateConfigOption(params.sessionId, MODE_CONFIG_ID, effectiveMode);
    return {};
  }

  async publishCurrent(sessionId: string, mode: string): Promise<void> {
    await this.options.sessionUpdate({
      sessionId,
      update: { sessionUpdate: "current_mode_update", currentModeId: mode },
    });
  }

  /**
   * Records the mode that Claude Code reports for `session`, and tells the
   * client. Claude Code reports it in the `init` frame at the start of each
   * turn and in a `status` frame after a change, including a change of its
   * own: a session started in `auto` while settings disable Auto mode is in
   * `default` a moment later, and without this the client keeps showing Auto
   * while every call asks.
   *
   * Changes nothing for the mode already recorded (what a frame names after a
   * change the adapter asked for), for a mode the session does not offer
   * (logged), or for a frame of a query the session no longer runs on.
   *
   * Ported from upstream claude-agent-acp #1740, parity round 27, item 245.
   */
  async modeReported(sessionId: string, session: S, mode: string): Promise<void> {
    if (this.options.getSession(sessionId) !== session) return;
    if (session.modes.currentModeId === mode) return;
    if (!this.isAvailable(session.modes.availableModes, mode)) {
      this.options.logError(
        `Claude Code reports permission mode "${mode}", which the session does not offer; keeping "${session.modes.currentModeId}".`,
      );
      return;
    }
    await this.publishCurrent(sessionId, mode);
    await this.options.updateConfigOption(sessionId, MODE_CONFIG_ID, mode);
  }

  async publishFallbackWarning(sessionId: string, session: SessionMode): Promise<void> {
    session.autoModeFallbackWarningPending = false;
    if (session.autoModeFallbackWarningShown) return;
    session.autoModeFallbackWarningShown = true;
    try {
      await this.options.sessionUpdate({
        sessionId,
        update: noticeOrTranscriptUpdate(
          AUTO_MODE_FALLBACK_NOTICE,
          this.options.supportsNotices?.() ?? false,
          noticeTranscriptText({
            ...AUTO_MODE_FALLBACK_NOTICE,
            description: AUTO_MODE_FALLBACK_REASON,
          }),
        ),
      });
    } catch (error) {
      // The fallback has already been applied; a failed advisory must not turn
      // the successful mode change into a failed request.
      this.options.logError(`Failed to publish Auto mode fallback warning: ${error}`);
    }
  }

  async publishFallbackState(sessionId: string, session: SessionMode): Promise<void> {
    await this.publishCurrent(sessionId, AUTO_MODE_FALLBACK);
    await this.publishFallbackWarning(sessionId, session);
  }

  private requireOpenSession(sessionId: string): S {
    const session = this.options.getSession(sessionId);
    if (!session) throw new Error("Session not found");
    if (session.queryClosed) {
      throw RequestError.internalError(undefined, this.options.sessionEndedMessage);
    }
    return session;
  }

  private isAutoUnavailable(
    session: SessionMode,
    modelId = session.models.currentModelId,
  ): boolean {
    const modelInfo = session.modelInfos.find((model) => model.value === modelId);
    return modelInfo !== undefined && modelInfo.supportsAutoMode !== true;
  }

  private isAvailable(availableModes: SessionModeState["availableModes"], modeId: string): boolean {
    return availableModes.some((mode) => mode.id === modeId);
  }

  private parseMode(modeId: string): PermissionMode {
    switch (modeId) {
      case "auto":
      case "default":
      case "acceptEdits":
      case "bypassPermissions":
      case "dontAsk":
      case "plan":
        return modeId;
      default:
        throw new Error("Invalid Mode");
    }
  }

  private buildAvailableModes(allowBypass: boolean): SessionModeState["availableModes"] {
    const modes: SessionModeState["availableModes"] = [
      {
        id: "default",
        name: "Manual",
        description: "Always ask before making changes",
        _meta: { kind: "standard" },
      },
      {
        id: "acceptEdits",
        name: "Accept edits",
        description: "Automatically accept all file edits",
        _meta: { kind: "standard" },
      },
      {
        id: "plan",
        name: "Plan",
        description: "Create a plan before making changes",
        _meta: { kind: "plan" },
      },
      {
        id: "auto",
        name: "Auto",
        description: "Claude handles permission decisions",
        _meta: { kind: "auto_review" },
      },
      // Re-implanted here — but NOT a fork override, and the attribution matters
      // to the next sync. `dontAsk` is upstream's own: introduced by 4db3d85
      // (#192) and still present in the merge base, then dropped from the
      // advertised catalogue by 996d488 (#1004) while `parseMode` went on
      // accepting it. Adopting upstream's new catalogue wholesale would have left
      // the adapter offering five modes where it had offered six, silently.
      // R2.5 names all six; the merge rescued upstream's code, not the fork's.
      // No `_meta.kind` is set: upstream's four kinds all describe a mode that
      // asks or auto-approves, and `dontAsk` denies instead — claiming any of
      // them would assert a semantic upstream has not defined for this mode.
      {
        id: "dontAsk",
        name: "Don't Ask",
        description: "Don't prompt for permissions, deny if not pre-approved",
      },
    ];
    if (allowBypass) {
      modes.push({
        id: "bypassPermissions",
        name: "Bypass permissions",
        description: "Accepts all permissions",
        _meta: { kind: "full_access" },
      });
    }
    return modes;
  }

  private async trySyncMode(
    query: Pick<Query, "setPermissionMode">,
    mode: PermissionMode,
    errorMessage: string,
  ): Promise<void> {
    try {
      await query.setPermissionMode(mode);
    } catch (error) {
      this.options.logError(errorMessage, error);
    }
  }
}
