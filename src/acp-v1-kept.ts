/**
 * What the ACP SDK's v1 schema no longer names since 2.16, and clients of this
 * adapter still use (parity round 30, item 313):
 *
 * - `session/rewind`, with the client capability `session.rewind` and the
 *   update `session_rewound`. The RFD went on in ACP v2 only;
 * - `usage` on the prompt response, which the `token_usage` update replaced.
 *
 * Zeo 0.68.0 reads both. The JSON is the one the SDK's 2.15 types described:
 * `acp-wire-rewind-usage.test.ts` holds it on the wire.
 */
import type {
  AnyMessage,
  ClientCapabilities as SdkClientCapabilities,
  InitializeRequest as SdkInitializeRequest,
  PromptResponse as SdkPromptResponse,
  Stream,
} from "@agentclientprotocol/sdk/unstable";
import { RequestError } from "@agentclientprotocol/sdk";

export const SESSION_REWIND_METHOD = "session/rewind";

type Meta = { _meta?: Record<string, unknown> | null };

/** The client's opt-in to `session/rewind`; counts only with `session.cursors`. */
export type RewindCapabilities = Meta;

export type ClientCapabilities = SdkClientCapabilities & {
  session?: { rewind?: RewindCapabilities | null } | null;
};

export type InitializeRequest = Omit<SdkInitializeRequest, "clientCapabilities"> & {
  clientCapabilities?: ClientCapabilities;
};

export type RewindSessionRequest = Meta & { sessionId: string; cursorId: string };
export type RewindSessionResponse = Meta;

/** The tokens of a prompt turn. Unlike the `Usage` of a `token_usage` update,
 *  `inputTokens` leaves the cached tokens out. */
export type PromptUsage = Meta & {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens?: number | null;
  cachedReadTokens?: number | null;
  cachedWriteTokens?: number | null;
};

export type PromptResponse = SdkPromptResponse & { usage?: PromptUsage | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The params of `session/rewind`; the handler refuses empty ids itself. */
export function parseRewindSessionRequest(params: unknown): RewindSessionRequest {
  const { sessionId, cursorId } = isRecord(params) ? params : {};
  if (typeof sessionId !== "string" || typeof cursorId !== "string") {
    throw RequestError.invalidParams(
      undefined,
      `${SESSION_REWIND_METHOD} params require a sessionId and a cursorId`,
    );
  }
  return { sessionId, cursorId };
}

/**
 * `stream` with an eye on its `initialize`: the SDK's parser drops
 * `session.rewind` from the client's capabilities, and `restore` puts it back
 * into the parsed request. A parser of our own on the method would not do: the
 * SDK refuses requests sent before `initialize` only when the method is
 * registered with the SDK's parser.
 */
export function keepRewindCapability(stream: Stream) {
  let declared: RewindCapabilities | undefined;
  const observe = (message: unknown) => {
    if (!isRecord(message) || message.method !== "initialize") return;
    const params = isRecord(message.params) ? message.params : {};
    const capabilities = isRecord(params.clientCapabilities) ? params.clientCapabilities : {};
    const session = isRecord(capabilities.session) ? capabilities.session : {};
    // As the SDK's 2.15 parser: anything but an object declares nothing.
    declared = isRecord(session.rewind) ? session.rewind : undefined;
  };
  return {
    stream: {
      writable: stream.writable,
      readable: stream.readable.pipeThrough(
        new TransformStream<AnyMessage, AnyMessage>({
          transform(message, controller) {
            observe(message);
            controller.enqueue(message);
          },
        }),
      ),
    } satisfies Stream,
    restore(request: SdkInitializeRequest): InitializeRequest {
      if (!declared) return request;
      const { clientCapabilities } = request;
      return {
        ...request,
        clientCapabilities: {
          ...clientCapabilities,
          session: { ...clientCapabilities?.session, rewind: declared },
        },
      };
    },
  };
}
