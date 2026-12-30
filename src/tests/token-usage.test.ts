// Parity round 30, item 313 — the counts of `token_usage` and
// `cumulativeUsage`. Ported from upstream claude-agent-acp #1923 and #1926.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelUsage, SDKAssistantMessage, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { cumulativeUsage, TokenUsageReports } from "../token-usage.js";
import { clearTranscriptPathCache } from "../transcript-path.js";
import { sleep } from "../utils.js";
import {
  appendSubagentTranscript,
  transcriptCall,
  transcriptCallUsage,
} from "./subagent-transcript-fixtures.js";
import { transcriptUser } from "./transcript-fixtures.js";

const event = (event: object, parent: string | null = null) =>
  ({ type: "stream_event", event, parent_tool_use_id: parent }) as SDKMessage;
const assistant = (
  id: string,
  output: number,
  { model = "claude-haiku-5-5", parent = null as string | null } = {},
) => {
  const { message } = transcriptCall(id, output);
  return {
    type: "assistant",
    message: { ...message, model },
    parent_tool_use_id: parent,
  } as unknown as SDKAssistantMessage;
};

describe("TokenUsageReports", () => {
  const sessionId = "44444444-4444-4444-8444-444444444444";
  const logger = { log: vi.fn(), error: vi.fn() };
  let configDir: string;
  const reportsOf = () => new TokenUsageReports(configDir, sessionId, logger);
  const append = (agentId: string, records: (Record<string, unknown> | string)[]) =>
    appendSubagentTranscript(configDir, sessionId, agentId, records);

  beforeEach(async () => {
    configDir = await mkdtemp(path.join(os.tmpdir(), "claude-acp-token-usage-"));
    clearTranscriptPathCache();
    logger.error.mockClear();
  });
  afterEach(() => rm(configDir, { recursive: true, force: true }));

  it("reports a streamed call once, at its end, with its final counts", () => {
    const reports = reportsOf();
    const { message } = assistant("msg_1", 8);
    const delta = (output_tokens: number, thinking_tokens: number) =>
      event({
        type: "message_delta",
        usage: {
          input_tokens: null,
          output_tokens,
          cache_read_input_tokens: null,
          cache_creation_input_tokens: null,
          output_tokens_details: { thinking_tokens },
        },
      });

    expect(reports.modelCall(event({ type: "message_start", message }))).toBeUndefined();
    // Claude Code sends the consolidated message before the end of the stream.
    expect(reports.modelCall(assistant("msg_1", 8))).toBeUndefined();
    expect(reports.modelCall(delta(20, 0))).toBeUndefined();
    expect(reports.modelCall(delta(95, 1))).toBeUndefined();
    expect(reports.modelCall(event({ type: "message_stop" }))).toEqual(transcriptCallUsage(95));
  });

  it("reports a call that did not stream once, and no synthetic message", () => {
    const reports = reportsOf();

    expect(reports.modelCall(assistant("msg_1", 95))).toEqual(transcriptCallUsage(95));
    expect(reports.modelCall(assistant("msg_1", 95))).toBeUndefined();
    expect(reports.modelCall(assistant("msg_2", 0, { model: "<synthetic>" }))).toBeUndefined();
  });

  it("leaves a subagent's messages out: their counts are the ones from the call's start", () => {
    const reports = reportsOf();
    const { message } = assistant("msg_1", 8);
    const parent = "toolu_1";

    expect(reports.modelCall(assistant("msg_1", 8, { parent }))).toBeUndefined();
    expect(reports.modelCall(event({ type: "message_start", message }, parent))).toBeUndefined();
    expect(reports.modelCall(event({ type: "message_stop" }, parent))).toBeUndefined();
  });

  it("reports each call of a subagent once, without the history", async () => {
    const history = transcriptCall("msg_0", 1, { timestamp: "2026-10-11T00:00:00.000Z" });
    const reports = reportsOf();
    await append("agent1", [history, transcriptCall("msg_1", 10), transcriptCall("msg_1", 10)]);
    await expect(reports.subagentCalls("agent1", "completed")).resolves.toEqual([
      transcriptCallUsage(10),
    ]);

    // A SendMessage call resumed it.
    await append("agent1", [transcriptCall("msg_2", 20)]);
    await expect(reports.subagentCalls("agent1", "completed")).resolves.toEqual([
      transcriptCallUsage(20),
    ]);
  });

  it("does not wait in a session that stores no transcript", async () => {
    const calls = reportsOf().subagentCalls("agent1", "completed");

    await expect(Promise.race([calls, sleep(500)])).resolves.toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each([
    ["waits for the transcript of a run that", "completed", [transcriptCallUsage(10)]],
    ["does not wait for the transcript of a run that was", "stopped", []],
  ])("%s %s", async (_name, status, usage) => {
    await append("agent1", []);

    const calls = reportsOf().subagentCalls("agent1", status);
    await sleep(100);
    await append("agent1", [transcriptCall("msg_1", 10)]);

    await expect(calls).resolves.toEqual(usage);
  });

  it("waits for the rest of a record that is half written", async () => {
    const reports = reportsOf();
    const line = JSON.stringify(transcriptCall("msg_1", 10));
    await append("agent1", [line.slice(0, 40)]);

    const calls = reports.subagentCalls("agent1", "completed");
    await sleep(100);
    await append("agent1", [`${line.slice(40)}\n`]);

    await expect(calls).resolves.toEqual([transcriptCallUsage(10)]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("reports the other calls when the transcript never gets the last one", async () => {
    const reports = reportsOf();
    await append("agent1", [transcriptCall("msg_1", 10), transcriptUser("u2", "Go on")]);

    await expect(reports.subagentCalls("agent1", "completed")).resolves.toEqual([
      transcriptCallUsage(10),
    ]);
  });

  it("takes a hand-back as the end of the run", async () => {
    const reports = reportsOf();
    const call = transcriptCall("msg_1", 10);
    call.message.stop_reason = "tool_use";
    call.message.content = [{ type: "tool_use", id: "toolu_h", name: "SubagentHandback" }];
    const handedBack = {
      type: "user",
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_h" }] },
    };
    await append("agent1", [call, handedBack]);

    const calls = reports.subagentCalls("agent1", "completed");

    await expect(Promise.race([calls, sleep(500)])).resolves.toEqual([transcriptCallUsage(10)]);
  });

  it("leaves out the parent's call that a fork's transcript starts with", async () => {
    const reports = reportsOf();
    const directive = "<fork-boilerplate>\n</fork-boilerplate>\nYour directive: Go";
    await append("fork", [
      transcriptCall("msg_parent", 5),
      {
        type: "user",
        uuid: "u1",
        message: { role: "user", content: [{ type: "text", text: directive }] },
      },
      transcriptCall("msg_1", 10),
    ]);

    await expect(reports.subagentCalls("fork", "completed")).resolves.toEqual([
      transcriptCallUsage(10),
    ]);
  });
});

describe("cumulativeUsage", () => {
  it("adds up the models of a result", () => {
    const spent = (inputTokens: number) =>
      ({
        inputTokens,
        outputTokens: 10,
        cacheReadInputTokens: 100,
        cacheCreationInputTokens: 1000,
      }) as ModelUsage;
    const parts = { outputTokens: 10, cachedReadTokens: 100, cachedWriteTokens: 1000 };

    expect(cumulativeUsage({ "claude-opus-5-6": spent(1), "claude-haiku-5-5": spent(2) })).toEqual({
      totalTokens: 2223,
      inputTokens: 2203,
      outputTokens: 20,
      cachedReadTokens: 200,
      cachedWriteTokens: 2000,
      models: [
        { model: "claude-opus-5-6", usage: { totalTokens: 1111, inputTokens: 1101, ...parts } },
        { model: "claude-haiku-5-5", usage: { totalTokens: 1112, inputTokens: 1102, ...parts } },
      ],
    });
  });

  it("counts a figure a backend left out as 0, never as NaN", () => {
    const partial = { inputTokens: 5, outputTokens: NaN } as ModelUsage;

    expect(cumulativeUsage({ m: partial })).toMatchObject({ totalTokens: 5, outputTokens: 0 });
  });
});
