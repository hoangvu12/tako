import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

import type { CallFrame, CallStart } from "../../packages/shared/voice-call.ts";
import type { VoiceServiceId } from "../../packages/shared/voice-services.ts";

export interface Probe { outcome: "worked" | "refused" | "no hand-over"; detail: string }

const BYTES_PER_MS = 32, FRAME_MS = 20;
const HAND_OVER_WAIT_MS = 20_000;
/** A model can take the functions and still fail on a function's answer. */
const AFTER_HAND_OVER_MS = 3_000;

/** Holds one call without a page, in which the person says one line that asks for work, and says what came of it. */
export async function probeModel({ url, service, model, line, trace }: { url: string; service: VoiceServiceId; model: string; line: Buffer; trace: string }): Promise<Probe> {
  const ask = async (method: string, path: string, body?: object) => {
    const response = await fetch(`${url}/api${path}`, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    return { ok: response.ok, status: response.status, body: await response.json() as any };
  };
  const messages = () => existsSync(trace) ? readFileSync(trace, "utf8") : "";
  const before = messages().length;
  const trouble = () => [...new Set(messages().slice(before).split("\n").flatMap((said) => /^\+\d+ ms ((?:in Error|in Warning|refused|closed) .*)/.exec(said)?.[1] ?? []))].join(" | ").slice(0, 600);

  const saved = await ask("PATCH", "/voice/settings", { models: { [service]: { answering: model } } });
  if (!saved.ok) throw new Error(`the server answered ${saved.status} to the model ${model}`);
  const { bot } = (await ask("POST", "/bots", {})).body as { bot: { id: string; threadId: string } };
  const started = await ask("POST", "/voice/call/start", { botId: bot.id, client: "desktop" });
  if (!started.ok) return { outcome: "refused", detail: trouble() || started.body.error };
  const { call: { callId } } = started.body as Extract<CallStart, { call: object }>;

  const socket = new WebSocket(`${url.replace("http", "ws")}/api/voice/call/${callId}/sound`, { origin: url });
  let openedAt = 0, sent = 0, ended = false;
  socket.on("message", (data, binary) => {
    const type = binary ? undefined : (JSON.parse(String(data)) as CallFrame).type;
    if (type === "open") openedAt = Date.now();
    if (type === "ended") ended = true;
  });
  socket.on("error", () => { ended = true; });
  socket.on("close", () => { ended = true; });
  const microphone = setInterval(() => {
    for (; openedAt && !ended && sent <= Date.now() - openedAt; sent += FRAME_MS) {
      const frame = Buffer.alloc(FRAME_MS * BYTES_PER_MS);
      line.subarray(sent * BYTES_PER_MS).copy(frame);
      socket.send(frame);
    }
  }, FRAME_MS);

  const lineMs = line.length / BYTES_PER_MS, giveUpAt = Date.now() + lineMs + HAND_OVER_WAIT_MS;
  let handedOverAt = 0;
  while (!ended && Date.now() < (handedOverAt ? handedOverAt + AFTER_HAND_OVER_MS : giveUpAt)) {
    await sleep(100);
    if (!handedOverAt && ((await ask("GET", `/threads/${bot.threadId}/messages`)).body.messages as Array<{ via?: string }>).some(({ via }) => via === "call")) handedOverAt = Date.now();
  }
  const detail = trouble(), refused = ended;
  clearInterval(microphone);
  await ask("POST", "/voice/call/end", { callId });
  socket.close();
  if (refused) return { outcome: "refused", detail };
  if (!handedOverAt) return { outcome: "no hand-over", detail: detail || `nothing asked of the bot ${HAND_OVER_WAIT_MS / 1000} s after the line` };
  return { outcome: "worked", detail: [`handed over ${((handedOverAt - openedAt - lineMs) / 1000).toFixed(1)} s after the line`, detail].filter(Boolean).join(" | ") };
}
