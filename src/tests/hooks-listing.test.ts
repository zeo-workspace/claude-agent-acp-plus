import { describe, expect, it } from "vitest";
import { fetchHooksListing, parseHooksListingRequest } from "../hooks-listing.js";

describe("_claude/hooks/listing", () => {
  it("requires a session id", () => {
    expect(() => parseHooksListingRequest({})).toThrow(/non-empty sessionId/);
    expect(() => parseHooksListingRequest(null)).toThrow(/non-empty sessionId/);
    expect(parseHooksListingRequest({ sessionId: "s1" })).toEqual({ sessionId: "s1" });
  });

  it("passes the CLI's listing through, unknown fields included", async () => {
    const listing = {
      events: [
        { name: "PreToolUse", summary: "Before a tool runs", supportsMatcher: true, hookCount: 1 },
      ],
      hooks: [
        {
          event: "PreToolUse",
          matcher: "Write",
          source: "projectSettings",
          type: "command",
          commandText: "./hooks/guard.sh",
          editable: { matcher: "Write", config: { type: "command", command: "./hooks/guard.sh" } },
          someFutureField: true,
        },
      ],
      policy: {
        disabledByPolicy: false,
        managedOnly: false,
        pluginOnly: false,
        allDisabled: false,
        policyHookCount: 0,
      },
    };
    const report = await fetchHooksListing({ getHooksListing: async () => listing });
    expect(report).toEqual({ status: "ok", listing });
  });

  it("answers unavailable when the SDK lacks the method", async () => {
    expect(await fetchHooksListing({})).toMatchObject({ status: "unavailable" });
  });

  it("answers unavailable when the CLI fails or answers no object", async () => {
    const failing = await fetchHooksListing({
      getHooksListing: async () => {
        throw new Error("control request timed out");
      },
    });
    expect(failing).toEqual({ status: "unavailable", message: "control request timed out" });
    expect(await fetchHooksListing({ getHooksListing: async () => [] })).toMatchObject({
      status: "unavailable",
    });
  });
});
