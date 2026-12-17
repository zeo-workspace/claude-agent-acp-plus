/**
 * Upstream #1829: a failed tool's text is fenced by `markdownEscape`, so a
 * Markdown fence inside the error cannot close the error block early and
 * turn the rest of the error -- and every later message -- into Markdown.
 */
import { describe, expect, it } from "vitest";
import { toolUpdateFromToolResult } from "../tools.js";

const monitor = { id: "toolu_m", name: "Monitor", input: {} };
const ERROR = "Invalid Markdown:\n```js\nx\n```\nTry again.";
const fenced = { type: "text", text: "````\n" + ERROR + "\n````" };

describe("a tool error holding a Markdown fence (#1829)", () => {
  it.each([
    ["a string", ERROR],
    ["a text block", [{ type: "text", text: ERROR }]],
  ])("stays inside the error block when the result is %s", (_label, content) => {
    const update = toolUpdateFromToolResult(
      { type: "tool_result", tool_use_id: "toolu_m", content: content as any, is_error: true },
      monitor as any,
    );
    expect(update.content).toEqual([{ type: "content", content: fenced }]);
  });

  it("leaves a plain error in a three-backtick fence", () => {
    const update = toolUpdateFromToolResult(
      { type: "tool_result", tool_use_id: "toolu_m", content: "plain", is_error: true },
      monitor as any,
    );
    expect(update.content).toEqual([
      { type: "content", content: { type: "text", text: "```\nplain\n```" } },
    ]);
  });
});
