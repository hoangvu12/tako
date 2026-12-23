import { describe, expect, it } from "vite-plus/test";

import { recordsText } from "./records-block.ts";
import { relaySendResult } from "./relay-send-result.ts";

const answer = (value: unknown, extra: { status?: number; isError?: boolean } = {}) => ({
  status: extra.status ?? 200,
  bytes: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ...(extra.isError ? { isError: true } : {}), content: [{ type: "text", text: recordsText("a connected app", typeof value === "string" ? value : JSON.stringify(value)) }] } })),
});

describe("what a connected app's answer says became of a send", () => {
  it.each([
    ["the app says it went out", answer({ successful: true, data: { id: "m1" } }), "sent"],
    ["the app refused the request", answer({ data: { results: [{ response: { successful: false, error: "400 Client Error: Bad Request" } }] } }), "failed"],
    ["the app refused it as an error", answer("Request failed with status code 403", { isError: true }), "failed"],
    ["the app timed out", answer({ successful: false, error: "Request timed out after 450 ms" }), "unknown"],
    ["the app broke while sending", answer({ successful: false, error: "HTTP 502" }), "unknown"],
    ["the app timed the request out", answer({ successful: false, status_code: 408 }), "unknown"],
    ["the relay turned it away", answer("no", { status: 401 }), "failed"],
    ["the relay timed the request out", answer("no", { status: 408 }), "unknown"],
    ["the relay broke", answer("no", { status: 502 }), "unknown"],
    ["the answer can't be read", { status: 200, bytes: new TextEncoder().encode("<html>") }, "unknown"],
  ])("%s", (_, given, state) => {
    expect(relaySendResult(given)).toEqual({ state });
  });
});
