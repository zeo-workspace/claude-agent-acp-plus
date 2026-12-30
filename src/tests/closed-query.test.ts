// Parity round 30, item 318 — the wait for the process of a closed query.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedQueryEnded } from "../closed-query.js";

/** A closed query whose stream ends when its process exits. */
function closedQuery(left: string[] = []) {
  let exit!: () => void;
  const exited = new Promise<void>((resolve) => (exit = resolve));
  const read: string[] = [];
  async function* stream() {
    for (const message of left) {
      read.push(message);
      yield message;
    }
    await exited;
  }
  return { query: stream(), exit, read };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("closedQueryEnded", () => {
  it("waits for the exit, past what the process still sends", async () => {
    // The consumer stops at the first message after the swap, before the exit.
    const { query, exit, read } = closedQuery(["last words", "more"]);
    let ended: boolean | undefined;
    const wait = closedQueryEnded(query, Promise.resolve(), 3_000).then((value) => (ended = value));

    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).toEqual(["last words", "more"]);
    expect(ended).toBeUndefined();

    exit();
    await wait;
    expect(ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for a query that no one read", async () => {
    const { query, exit } = closedQuery();
    const wait = closedQueryEnded(query, undefined, 3_000);
    exit();
    expect(await wait).toBe(true);
  });

  it("gives up at the limit when the process hangs", async () => {
    const { query } = closedQuery();
    const wait = closedQueryEnded(query, undefined, 3_000);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await wait).toBe(false);
  });

  it("takes a stream that fails as ended", async () => {
    // eslint-disable-next-line require-yield
    const query = (async function* () {
      throw new Error("process exited with code 143");
    })();
    expect(await closedQueryEnded(query, Promise.reject(new Error("x")), 3_000)).toBe(true);
  });
});
