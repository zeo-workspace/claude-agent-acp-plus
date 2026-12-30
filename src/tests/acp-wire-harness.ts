/**
 * A client that speaks raw JSON-RPC lines to the real `serveAcp`, over an
 * in-memory byte stream. It uses no ACP SDK: the SDK's own client drops the
 * fields its schema does not know, and those fields are what the wire suites
 * assert on. Vitest-free, like helpers.ts.
 */
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { serveAcp } from "../acp-agent.js";
import { waitFor } from "./child-sessions-harness.js";

export type Wire = Record<string, any>;

const open: { close: () => Promise<void> }[] = [];

/** Closes every connection a test opened; call from `afterEach`. */
export async function closeWires() {
  for (const wire of open.splice(0)) await wire.close();
}

export function rawClient() {
  const toAgent = new TransformStream<Uint8Array, Uint8Array>();
  const toClient = new TransformStream<Uint8Array, Uint8Array>();
  const silent = { log: () => {}, error: () => {} };
  const { agent, connection } = serveAcp(ndJsonStream(toClient.writable, toAgent.readable), silent);
  const writer = toAgent.writable.getWriter();
  const received: Wire[] = [];
  // Ends with the connection; nothing waits for it.
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of toClient.readable) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) received.push(JSON.parse(line));
      }
    }
  })().catch(() => {});
  let lastId = 0;

  /** Sends a request and resolves with the whole raw response. */
  async function request(method: string, params: unknown): Promise<Wire> {
    const id = ++lastId;
    await writer.write(
      new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"),
    );
    const answer = () => received.find((m) => m.id === id && m.method === undefined);
    await waitFor(() => answer() !== undefined, `the answer to ${method}`);
    return answer()!;
  }
  /** The raw `update` of every `session/update` received, in order. */
  const updates = (sessionId?: string): Wire[] =>
    received
      .filter(
        (m) =>
          m.method === "session/update" &&
          (sessionId === undefined || m.params.sessionId === sessionId),
      )
      .map((m) => m.params.update);

  open.push({
    close: async () => {
      await agent.dispose().catch(() => {});
      connection.close();
      writer.abort().catch(() => {});
    },
  });
  return { agent, request, updates, received };
}
