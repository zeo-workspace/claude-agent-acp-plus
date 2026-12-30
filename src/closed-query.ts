/** How long a rewind waits for the process it replaced. The SDK ends the
 *  stream of a closed query about 2 seconds after the close, exit or not. */
export const CLOSED_QUERY_EXIT_LIMIT_MS = 3_000;

/**
 * Waits until the process of a closed query has exited: the SDK ends the
 * query's stream then. `reader` is the consumer that read the stream so far, if
 * any; it can stop before the end, so the rest is read here. False when
 * `limitMs` passed first.
 *
 * Adapted from upstream claude-agent-acp #1907, which waits for the reader only.
 */
export async function closedQueryEnded(
  query: Pick<AsyncIterator<unknown>, "next">,
  reader: Promise<unknown> | undefined,
  limitMs: number,
): Promise<boolean> {
  let expired = false;
  const ended = (async () => {
    try {
      await reader;
    } catch {
      // The consumer reports its own failure.
    }
    try {
      while (!expired && !(await query.next()).done);
    } catch {
      // A process that did not exit cleanly has exited too.
    }
    return true;
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(false);
    }, limitMs);
  });
  try {
    return await Promise.race([ended, limit]);
  } finally {
    clearTimeout(timer);
  }
}
