import { on } from "node:events";

import { CallRefused, type Speed, type SpeedChoice } from "../contract.ts";
import { modelToUse } from "../models.ts";
import { jsonIn, OPEN_TIMEOUT_MS, openSocket, type Opening } from "../service-socket.ts";
import type { SpeakingService } from "./contract.ts";

const NORMAL_ONLY: SpeedChoice = { kind: "stops", stops: [1] };

export const speedsOf = ({ models }: Pick<SpeakingService, "models">, model: string | undefined, key: string): SpeedChoice =>
  modelToUse(models, model, key).speeds ?? NORMAL_ONLY;

const WORDS_AS_RATES = { slower: 0.85, normal: 1, faster: 1.15 } as const;

export function rateWithin({ min, max }: { min: number; max: number }, speed: Speed): number {
  const rate = Math.min(max, Math.max(min, typeof speed === "number" ? speed : WORDS_AS_RATES[speed]));
  return Math.round(rate * 20) / 20;
}

async function inTime<T>(work: Promise<T>, withinMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new CallRefused("network", "no sound in time")), withinMs);
  });
  try { return await Promise.race([work, late]); }
  finally { clearTimeout(timer); }
}

export async function* spokenSound(start: (stop: AbortSignal) => AsyncIterable<Uint8Array>, signal: AbortSignal, withinMs = OPEN_TIMEOUT_MS): AsyncGenerator<Uint8Array> {
  if (signal.aborted) return;
  const through = new AbortController();
  const pieces = start(AbortSignal.any([signal, through.signal]))[Symbol.asyncIterator]();
  let half: Uint8Array = new Uint8Array();
  try {
    for (;;) {
      const { done, value } = await inTime(pieces.next(), withinMs);
      if (done || signal.aborted) return;
      const sound = Buffer.concat([half, value]), whole = sound.length - sound.length % 2;
      half = sound.subarray(whole);
      if (whole) yield sound.subarray(0, whole);
    }
  } catch (error) {
    if (signal.aborted) return;
    throw error instanceof CallRefused ? error : new CallRefused("network", "the sound broke off");
  } finally {
    through.abort();
  }
}

export async function* soundOverHttp({ url, headers, body, refusalFor }: {
  url: string;
  headers: Record<string, string>;
  body: object;
  refusalFor(status: number, said: string): CallRefused;
}, stop: AbortSignal): AsyncGenerator<Uint8Array> {
  const response = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: stop });
  if (!response.ok) throw refusalFor(response.status, await response.text());
  if (response.body) yield* response.body;
}

export async function* soundOverSocket<Message>({ url, headers, say, soundIn, refusedBy }: Pick<Opening<never>, "url" | "headers" | "refusedBy"> & {
  say: readonly object[];
  soundIn(message: Message): Uint8Array | "done" | undefined;
}, stop: AbortSignal): AsyncGenerator<Uint8Array> {
  let closedWith = 0;
  const messages = await openSocket({
    url, signal: stop, log: () => {},
    ...(headers ? { headers } : {}),
    ...(refusedBy ? { refusedBy } : {}),
    line: { onOpen: (ws) => {
      ws.on("error", () => {});
      ws.on("close", (code) => { closedWith = code; });
      stop.addEventListener("abort", () => ws.terminate(), { once: true });
      const heard = on(ws, "message", { signal: stop, close: ["close"] });
      for (const message of say) ws.send(JSON.stringify(message));
      return heard;
    } },
  });
  for await (const [data] of messages) {
    const message = jsonIn<Message>(data), sound = message && soundIn(message);
    if (sound === "done") return;
    if (sound) yield sound;
  }
  throw new CallRefused(closedWith === 1006 ? "network" : "service", `closed ${closedWith}`);
}
