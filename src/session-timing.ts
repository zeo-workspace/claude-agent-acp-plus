type TimingLogger = {
  log: (...args: unknown[]) => void;
};

/** Small phase timer for session lifecycle diagnostics. */
export class SessionTiming {
  private readonly startedAt: number;
  private phaseStartedAt: number;

  constructor(
    private readonly logger: TimingLogger | undefined,
    private readonly operation: string,
    private readonly sessionId: string,
    startedAt = performance.now(),
  ) {
    this.startedAt = startedAt;
    this.phaseStartedAt = startedAt;
  }

  phase(name: string, detail = ""): void {
    const finishedAt = performance.now();
    this.logger?.log(
      `[session/${this.operation}] sessionId=${this.sessionId} phase=${name} durationMs=${Math.round(finishedAt - this.phaseStartedAt)} totalMs=${Math.round(finishedAt - this.startedAt)}${detail}`,
    );
    this.phaseStartedAt = finishedAt;
  }
}

/** The environment variable that turns on debug-level session timing. Debug is
 *  off by default (it logs on every lookup); set it to `debug` to measure the
 *  transcript lookups, list and load without a rebuild. Named after
 *  `CLAUDE_AGENT_LOGS`, which picks where the lines go. */
export const SESSION_LOG_LEVEL_ENV = "CLAUDE_AGENT_LOG_LEVEL";

/** A {@link SessionTiming} whose lines are debug level: it logs only when
 *  `CLAUDE_AGENT_LOG_LEVEL=debug`, and is a silent timer otherwise. */
export function debugSessionTiming(
  logger: TimingLogger | undefined,
  operation: string,
  sessionId: string,
  env: Record<string, string | undefined> = process.env,
): SessionTiming {
  const enabled = env[SESSION_LOG_LEVEL_ENV]?.toLowerCase() === "debug";
  return new SessionTiming(enabled ? logger : undefined, operation, sessionId);
}
