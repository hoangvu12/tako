// A model provider that speaks the Anthropic, OpenAI Responses, OpenAI chat and Gemini protocols, answers "ok" to everything
// and keeps every request a real engine sends it.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Json = Record<string, any>;
export interface ModelStandIn { url: string; requests: Json[]; close(): Promise<void> }

const stream = (res: ServerResponse, events: (Json | string)[], named = false) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) res.write(`${named && typeof event !== "string" ? `event: ${event.type}\n` : ""}data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`);
  res.end();
};

function answer(res: ServerResponse, path: string, body: Json, id: string): void {
  const { model } = body, usage = { input_tokens: 10, output_tokens: 2 };
  if (path.endsWith("/messages")) {
    const message = { id, type: "message", role: "assistant", model, stop_sequence: null, usage };
    if (!body.stream) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ...message, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }));
    return stream(res, [
      { type: "message_start", message: { ...message, content: [], stop_reason: null } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
      { type: "message_stop" },
    ], true);
  }
  if (path.endsWith("/responses")) {
    const item = { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: "ok", annotations: [] }] };
    const response = { id, object: "response", created_at: 1, status: "completed", model, output: [item], usage: { ...usage, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 12 } };
    return stream(res, [
      { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response },
    ], true);
  }
  if (path.endsWith(":streamGenerateContent")) {
    return stream(res, [{ candidates: [{ content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 } }]);
  }
  const chunk = { id, object: "chat.completion.chunk", created: 1, model };
  stream(res, [
    { ...chunk, choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] },
    { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } },
    "[DONE]",
  ]);
}

export async function startModelStandIn(port = 0): Promise<ModelStandIn> {
  const requests: Json[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (part) => { raw += part; });
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0]!;
      if (/\/(messages|responses|chat\/completions|models\/[^/]+:streamGenerateContent)$/.test(path)) {
        const body = JSON.parse(raw) as Json;
        requests.push(body);
        return answer(res, path, body, `r${requests.length}`);
      }
      const known: Json = path.endsWith("/models") ? { data: [{ id: "stand-in", object: "model" }] } : { input_tokens: 10 };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(known));
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

/** A request cut into the parts a provider reads in order: tools, instructions, then each block of the conversation.
 * Two requests share a cached start as far as these are the same; the cache marks themselves don't count. */
export function requestParts(body: Json): string[] {
  const unmarked = (value: unknown) => JSON.stringify(value, (key, inner) => (key === "cache_control" ? undefined : inner));
  const blocks = ((body.messages ?? body.input ?? body.contents ?? []) as Json[]).flatMap(({ role, content, parts, ...rest }) =>
    (parts ?? (Array.isArray(content) ? content : [content === undefined ? rest : { type: "text", text: content }])).map((block: Json) => ({ role, block })));
  return [body.tools, body.system, body.instructions, body.systemInstruction, ...blocks].filter((part) => part !== undefined).map(unmarked);
}
