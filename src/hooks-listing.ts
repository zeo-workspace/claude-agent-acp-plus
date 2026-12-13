/**
 * `_claude/hooks/listing` — the hooks that apply to a session, for Zeo's Hooks
 * page (zeo#1 step 2b, hub docs/AGENT-HOOKS-PROPOSAL.md §8).
 *
 * The CLI answers the control request `get_hooks_listing` with what its own
 * read-only /hooks menu renders: every hook by event and matcher with its
 * source (user, project, local, plugin, session), the event catalog an add
 * form needs, the managed-policy locks, and for each row it may write the entry
 * as stored (`editable`), which is the target `claude edit-hook` takes. The
 * VS Code extension builds its editor on the same answer.
 *
 * `Query.getHooksListing()` exists on the SDK's query object (0.3.341) but not
 * in its public types, so it is reached through a structural type, and an SDK
 * that lacks it answers `unavailable` instead of throwing. The listing is
 * passed through as the CLI wrote it: Zeo renders it, and a field this adapter
 * does not know must still reach a newer client.
 *
 * Read-only on purpose. Writes go through `claude edit-hook`, run by the client
 * outside any agent session; the CLI refuses it inside one so that an agent
 * cannot edit its own hooks, and this adapter offers no write path either.
 */
import { RequestError } from "@agentclientprotocol/sdk";

export const HOOKS_LISTING_METHOD = "_claude/hooks/listing";
export const HOOKS_LISTING_CAPABILITY_KEY = "_claude/hooks";
export const HOOKS_LISTING_CAPABILITY_VERSION = 1;

export type HooksListingRequest = { sessionId: string };

export type HooksListingReport =
  { status: "ok"; listing: Record<string, unknown> } | { status: "unavailable"; message: string };

/** The part of the SDK's query object this module uses. */
export type HooksListingQuery = { getHooksListing?: () => Promise<unknown> };

/** Validate raw JSON-RPC params for `_claude/hooks/listing`. */
export function parseHooksListingRequest(params: unknown): HooksListingRequest {
  const sessionId =
    params && typeof params === "object"
      ? (params as Record<string, unknown>).sessionId
      : undefined;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      `${HOOKS_LISTING_METHOD} params require a non-empty sessionId`,
    );
  }
  return { sessionId };
}

/** Ask the query for its listing. Never throws. */
export async function fetchHooksListing(query: HooksListingQuery): Promise<HooksListingReport> {
  if (typeof query.getHooksListing !== "function") {
    return {
      status: "unavailable",
      message: "this Claude Agent SDK does not offer the hooks listing",
    };
  }
  try {
    const listing = await query.getHooksListing();
    if (!listing || typeof listing !== "object" || Array.isArray(listing)) {
      return {
        status: "unavailable",
        message: "the CLI answered the hooks listing with no object",
      };
    }
    return { status: "ok", listing: listing as Record<string, unknown> };
  } catch (error) {
    return {
      status: "unavailable",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
