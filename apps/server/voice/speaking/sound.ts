import { on } from "node:events";

import { CallRefused } from "../contract.ts";
import { jsonIn, OPEN_TIMEOUT_MS, openSocket, type Opening } from "../service-socket.ts";

async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new CallRefused("network", "no sound in time")), OPEN_TIMEOUT_MS);
  });
  try { return await Promise.race([work, late]); }
  finally { clearTimeout(timer); }
}

export async function* spokenSound(start: (stop: AbortSignal) => AsyncIterable<Uint8Array>, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  if (signal.aborted) return;
  const through = new AbortController();
  const pieces = start(AbortSignal.any([signal, through.signal]))[Symbol.asyncIterator]();
  let half: Uint8Array = new Uint8Array();
  try {
    for (;;) {
      const { done, value } = await inTime(pieces.next());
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
