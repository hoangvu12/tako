import { randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, expect, it } from "vite-plus/test";

import type { SendTurnInput } from "../contracts.ts";
import { recordEvents } from "../testing/events.ts";
import { SEND_MESSAGE_PATH } from "./agents-send-message-tool.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";

interface ChatRequest {
  messages: Array<{ role: string; content: unknown; tool_call_id?: string }>;
}

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const send = (response: ServerResponse, id: string, text: string | undefined, endTurn: boolean) => {
  const call = { index: 0, id, type: "function", function: { name: "agents_send_message", arguments: JSON.stringify({ text, end_turn: endTurn }) } };
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: null, tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\n`);
  response.end("data: [DONE]\n\n");
};

const callNothing = (response: ServerResponse, id: string) => {
  const call = { index: 0, id, type: "function", function: { name: "save_note", arguments: "{}" } };
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: null, tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\ndata: [DONE]\n\n`);
};

async function runTurn(replies: Array<(response: ServerResponse) => void>, writtenDuringFirstSend?: string) {
  const requests: ChatRequest[] = [];
  const posted: unknown[] = [];
  const threadId = randomUUID();
  const server = createServer(async (request, response) => {
    if (request.url === "/v1/models") {
      response.setHeader("content-type", "application/json");
      response.end('{"data":[]}');
      return;
    }
    if (request.method !== "POST") { response.writeHead(404); response.end(); return; }
    let data = "";
    for await (const part of request) data += part.toString();
    if (request.url === SEND_MESSAGE_PATH) {
      posted.push(JSON.parse(data));
      if (writtenDuringFirstSend && posted.length === 1) await instance.adapter.steer!(threadId, writtenDuringFirstSend);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ text: "Sent." }));
      return;
    }
    if (request.url !== "/v1/chat/completions") {
      response.setHeader("content-type", "application/json");
      response.end("{}");
      return;
    }
    requests.push(JSON.parse(data) as ChatRequest);
    const reply = replies[requests.length - 1];
    if (reply) return reply(response);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Anything else?" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the provider did not bind TCP");
  const origin = `http://127.0.0.1:${address.port}`;
  const instance = await OpenAICompatDriver.create({
    instanceId: randomUUID(), displayName: "Send fixture", enabled: true,
    config: { url: `${origin}/v1`, apiKeyEnv: "FIXTURE_CHAT_KEY" },
    environment: { FIXTURE_CHAT_KEY: "fixture-key" },
  });
  const recorder = recordEvents(instance.adapter);
  cleanups.push(async () => {
    recorder.stop();
    await instance.dispose();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const agents: NonNullable<SendTurnInput["integrations"]>["agents"] = {
    command: process.execPath,
    args: [join(dirname(fileURLToPath(import.meta.url)), "agents-proxy.ts")],
    env: { TAKO_HARNESS_URL: origin, TAKO_BOT_ID: "bot-chat", TAKO_THREAD_ID: "thread-chat", TAKO_COMMS_TOKEN: "fixture-token", TAKO_TURN_DEPTH: "0" },
  };

  await instance.adapter.sendTurn({ threadId, text: "How big is the backup?", model: "fixture-model", integrations: { agents } });
  const completed = await recorder.until((event) => event.type === "turn.completed", 20_000);

  const errors = recorder.events.flatMap((event) => event.type === "runtime.error" ? [event.message] : []);
  return { completed, requests, posted, errors };
}

it("answers a message the person writes while the bot sends what was to be its last one", async () => {
  const { completed, requests, posted } = await runTurn([
    (response) => send(response, "call_1", "It's 4.2 GB.", true),
    (response) => send(response, "call_2", "Yesterday's was 4.1 GB.", true),
  ], "And yesterday's?");

  expect(completed).toMatchObject({ ok: true });
  expect(requests).toHaveLength(2);
  expect(requests[1]!.messages.at(-1)).toEqual({ role: "user", content: "And yesterday's?" });
  expect(posted).toEqual([{ text: "It's 4.2 GB.", end_turn: true }, { text: "Yesterday's was 4.1 GB.", end_turn: true }]);
});

it.each([["with text", "It's 4.2 GB."], ["without text", undefined]])("ends an API turn on a send %s and end_turn: true, asking the provider nothing more", async (_label, lastText) => {
  const { completed, requests, posted } = await runTurn([
    (response) => send(response, "send-ack", "Checking the backup.", false),
    (response) => send(response, "send-answer", lastText, true),
  ]);

  expect(completed).toMatchObject({ ok: true });
  expect(posted).toEqual([{ text: "Checking the backup.", end_turn: false }, { text: lastText, end_turn: true }]);
  expect(requests).toHaveLength(2);
  expect(requests[1]!.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "send-ack" });
}, 30_000);

it("holds back a closing send that hides a failed call, and settles on the one that says what failed", async () => {
  const { completed, posted, errors } = await runTurn([
    (response) => callNothing(response, "save"),
    (response) => send(response, "claim", "Saved your note.", true),
    (response) => send(response, "owned", "I couldn't save your note.", true),
  ]);

  expect(posted).toEqual([{ text: "I couldn't save your note.", end_turn: true }]);
  expect(completed).toMatchObject({ ok: true });
  expect(errors).toEqual([]);
}, 30_000);

it("stops the turn as failed when every closing send hides the failed call", async () => {
  const claim = (id: string) => (response: ServerResponse) => send(response, id, "Saved your note.", true);
  const { completed, requests, posted, errors } = await runTurn([(response) => callNothing(response, "save"), claim("a"), claim("b"), claim("c")]);

  expect(requests).toHaveLength(4);
  expect(posted).toEqual([{ text: "Saved your note.", end_turn: true }]);
  expect(completed).toMatchObject({ ok: false, stopReason: "tool_error" });
  expect(errors).toEqual([expect.stringContaining("Stopped because the tool call “save_note” failed.")]);
}, 30_000);

it("settles at once when a message sent before the closing one already said what failed", async () => {
  const { completed, posted, errors } = await runTurn([
    (response) => callNothing(response, "save"),
    (response) => send(response, "owned", "I couldn't save your note.", false),
    (response) => send(response, "close", "Want me to try again later?", true),
  ]);

  expect(posted).toHaveLength(2);
  expect(completed).toMatchObject({ ok: true });
  expect(errors).toEqual([]);
}, 30_000);
