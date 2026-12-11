import { describe, expect, it, vi } from "vitest";
import type { SessionNotification } from "@agentclientprotocol/sdk/unstable";
import { AUTO_MODE_FALLBACK, type SessionMode, SessionModeManager } from "../session-mode.js";

const SESSION_ID = "session-1";

function createSession(overrides: Partial<SessionMode> = {}): SessionMode {
  return {
    query: { setPermissionMode: vi.fn() },
    modes: {
      currentModeId: "default",
      availableModes: [
        { id: "default", name: "Manual" },
        { id: "acceptEdits", name: "Accept edits" },
        { id: "plan", name: "Plan" },
        { id: "auto", name: "Auto" },
      ],
    },
    models: { currentModelId: "opus" },
    modelInfos: [{ value: "opus", displayName: "Opus", description: "", supportsAutoMode: true }],
    ...overrides,
  };
}

function createNotifications(updates: SessionNotification[]) {
  return {
    sessionUpdate: vi.fn(async (update: SessionNotification) => {
      updates.push(update);
    }),
    logError: vi.fn(),
  };
}

function createManager(
  session: SessionMode | undefined,
  updates: SessionNotification[] = [],
  options: { supportsNotices?: boolean } = {},
) {
  const notifications = createNotifications(updates);
  const updateConfigOption = vi.fn();
  const manager = new SessionModeManager({
    ...notifications,
    getSession: () => session,
    sessionEndedMessage: "start a new session",
    updateConfigOption,
    ...(options.supportsNotices !== undefined
      ? { supportsNotices: () => options.supportsNotices! }
      : {}),
  });
  return { manager, notifications, updateConfigOption };
}

describe("session mode", () => {
  it("applies a valid mode to the SDK query", async () => {
    const session = createSession();
    const { manager } = createManager(session);
    await expect(manager.selectMode(SESSION_ID, "plan")).resolves.toBe("plan");
    expect(session.query.setPermissionMode).toHaveBeenCalledWith("plan");
  });

  it("records the mode Claude Code says is in effect, not the one asked for (SDK 0.3.332)", async () => {
    const session = createSession({
      query: { setPermissionMode: vi.fn(async () => ({ mode: "default" as const })) },
    });
    const updates: SessionNotification[] = [];
    const { manager, updateConfigOption } = createManager(session, updates);
    await manager.setSessionMode({ sessionId: SESSION_ID, modeId: "acceptEdits" });
    expect(session.query.setPermissionMode).toHaveBeenCalledWith("acceptEdits");
    expect(updateConfigOption).toHaveBeenCalledWith(SESSION_ID, "mode", "default");
    expect(updates.map((u) => u.update)).toContainEqual({
      sessionUpdate: "current_mode_update",
      currentModeId: "default",
    });
  });

  it("keeps the asked mode when the answer names none", async () => {
    const session = createSession({ query: { setPermissionMode: vi.fn(async () => undefined) } });
    const { manager } = createManager(session);
    await expect(manager.selectMode(SESSION_ID, "plan")).resolves.toBe("plan");
  });

  it("rejects invalid and unavailable modes before touching the query", async () => {
    const session = createSession();
    const { manager } = createManager(session);
    await expect(manager.selectMode(SESSION_ID, "future")).rejects.toThrow("Invalid Mode");
    await expect(manager.selectMode(SESSION_ID, "bypassPermissions")).rejects.toThrow(
      "Mode bypassPermissions is not available in this session",
    );
    expect(session.query.setPermissionMode).not.toHaveBeenCalled();
  });

  it("detects model-specific Auto availability", () => {
    const session = createSession({
      modelInfos: [
        { value: "opus", displayName: "Opus", description: "", supportsAutoMode: true },
        { value: "haiku", displayName: "Haiku", description: "" },
      ],
    });
    const { manager } = createManager(session);
    expect(manager.effectiveMode(session, "auto")).toBe("auto");
    session.models.currentModelId = "haiku";
    expect(manager.effectiveMode(session, "auto")).toBe("acceptEdits");
    session.models.currentModelId = "unknown";
    expect(manager.effectiveMode(session, "auto")).toBe("auto");
  });

  it("falls Auto back to Accept edits and warns only once per session", async () => {
    const updates: SessionNotification[] = [];
    const session = createSession({
      models: { currentModelId: "haiku" },
      modelInfos: [{ value: "haiku", displayName: "Haiku", description: "" }],
    });
    const { manager } = createManager(session, updates);

    await expect(manager.selectMode(SESSION_ID, "auto")).resolves.toBe(AUTO_MODE_FALLBACK);
    await manager.selectMode(SESSION_ID, "auto");

    expect(session.query.setPermissionMode).toHaveBeenCalledTimes(2);
    expect(session.query.setPermissionMode).toHaveBeenCalledWith("acceptEdits");
    expect(
      updates.filter((notification) => notification.update.sessionUpdate === "agent_message_chunk"),
    ).toHaveLength(1);
    expect(updates[0].update).toEqual({
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: "\n\n> **Auto mode unavailable:** the selected model does not support Auto mode; using Accept edits instead.\n\n",
      },
    });
  });

  it("warns about the Auto fallback as a live notice when the client can present one", async () => {
    const updates: SessionNotification[] = [];
    const session = createSession({
      models: { currentModelId: "haiku" },
      modelInfos: [{ value: "haiku", displayName: "Haiku", description: "" }],
    });
    const { manager } = createManager(session, updates, { supportsNotices: true });

    await expect(manager.selectMode(SESSION_ID, "auto")).resolves.toBe(AUTO_MODE_FALLBACK);
    await manager.selectMode(SESSION_ID, "auto");

    expect(updates.map((notification) => notification.update)).toEqual([
      {
        sessionUpdate: "notice",
        severity: "warning",
        title: "Auto mode unavailable",
        description: "The selected model does not support Auto mode; using Accept edits instead.",
      },
    ]);
  });

  it("handles setSessionMode and publishes the updated config option", async () => {
    const updates: SessionNotification[] = [];
    const session = createSession();
    const { manager, notifications, updateConfigOption } = createManager(session, updates);

    await manager.setSessionMode({ sessionId: SESSION_ID, modeId: "plan" });

    expect(updateConfigOption).toHaveBeenCalledWith(SESSION_ID, "mode", "plan");
    expect(notifications.sessionUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ sessionUpdate: "current_mode_update" }),
      }),
    );
  });

  // Upstream #1740, parity round 27, item 245.
  it.each([
    {
      name: "records a mode that Claude Code reports, and tells the client",
      reported: "plan",
      recorded: "plan",
    },
    { name: "changes nothing for a report of the recorded mode", reported: "default" },
    {
      name: "logs a reported mode that the session does not offer, and keeps the recorded one",
      reported: "dontAsk",
      logged: true,
    },
    {
      name: "changes nothing for a report from a query that the session no longer runs on",
      reported: "plan",
      fromFormerQuery: true,
    },
  ] as const)("$name", async ({ reported, recorded, logged = false, fromFormerQuery = false }) => {
    const session = createSession();
    const updates: SessionNotification[] = [];
    const { manager, notifications, updateConfigOption } = createManager(session, updates);

    await manager.modeReported(SESSION_ID, fromFormerQuery ? createSession() : session, reported);

    expect(updates).toEqual(
      recorded
        ? [
            {
              sessionId: SESSION_ID,
              update: { sessionUpdate: "current_mode_update", currentModeId: recorded },
            },
          ]
        : [],
    );
    expect(updateConfigOption.mock.calls).toEqual(recorded ? [[SESSION_ID, "mode", recorded]] : []);
    expect(notifications.logError).toHaveBeenCalledTimes(logged ? 1 : 0);
  });

  it("rejects missing and closed sessions", async () => {
    await expect(
      createManager(undefined).manager.setSessionMode({ sessionId: SESSION_ID, modeId: "plan" }),
    ).rejects.toThrow("Session not found");

    await expect(
      createManager(createSession({ queryClosed: true })).manager.setSessionMode({
        sessionId: SESSION_ID,
        modeId: "plan",
      }),
    ).rejects.toThrow("start a new session");
  });

  it("initializes the stable mode catalog and falls unsupported Auto back", async () => {
    const setPermissionMode = vi.fn();
    const { manager, notifications } = createManager(undefined);
    const result = await manager.initialize({
      query: { setPermissionMode },
      requestedMode: "auto",
      currentModelInfo: { value: "haiku", displayName: "Haiku", description: "" },
      currentModelId: "haiku",
    });

    expect(result.modes.currentModeId).toBe("acceptEdits");
    expect(result.modes.availableModes.map((mode) => mode.id)).toEqual(
      expect.arrayContaining(["default", "acceptEdits", "plan", "auto"]),
    );
    expect(result.autoModeFallbackWarningPending).toBe(true);
    expect(setPermissionMode).toHaveBeenCalledWith("acceptEdits");
    expect(notifications.logError).toHaveBeenCalledWith(expect.stringContaining("falling back"));
  });

  it("keeps mode state and its config option synchronized", () => {
    const session = {
      ...createSession(),
      configOptions: [SessionModeManager.configOption(createSession().modes)],
    };
    createManager(session).manager.syncConfig(session, "plan");

    expect(session.modes.currentModeId).toBe("plan");
    expect(session.configOptions[0].currentValue).toBe("plan");
  });

  it("remembers the mode the session left when it entered plan mode", () => {
    const session = {
      ...createSession(),
      configOptions: [SessionModeManager.configOption(createSession().modes)],
    };
    const { manager } = createManager(session);

    manager.syncConfig(session, "bypassPermissions");
    manager.syncConfig(session, "plan");
    expect(session.prePlanMode).toBe("bypassPermissions");

    // A repeated plan sync (e.g. EnterPlanMode while already planning) keeps it.
    manager.syncConfig(session, "plan");
    expect(session.prePlanMode).toBe("bypassPermissions");

    manager.syncConfig(session, "auto");
    expect(session.prePlanMode).toBeUndefined();
  });

  it("reconciles Auto after a model switch", async () => {
    const session = createSession();
    session.modes.currentModeId = "auto";
    const { manager } = createManager(session);

    await expect(
      manager.reconcileForModel(session, {
        value: "haiku",
        displayName: "Haiku",
        description: "",
      }),
    ).resolves.toBe(true);
    expect(session.modes.currentModeId).toBe("acceptEdits");
    expect(session.query.setPermissionMode).toHaveBeenCalledWith("acceptEdits");
  });
});
