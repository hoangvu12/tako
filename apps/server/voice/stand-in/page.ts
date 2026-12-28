import { expect } from "vite-plus/test";
import { WebSocket } from "ws";

import type { CallFrame } from "../../../../packages/shared/voice-call.ts";

export async function joinSound(base: string, callId: string, { origin, session }: { origin: string; session?: string } = { origin: base }) {
  const frames: CallFrame[] = [], wordsCameAt: Array<{ text: string; at: number }> = [];
  let soundBytes = 0, loudest = 0, playsUntil = 0, playing: Array<{ id: string; from: number }> = [];
  const tellHeard = (heard: typeof playing) => {
    playing = playing.filter((turn) => !heard.includes(turn));
    for (const { id, from } of heard) socket.send(JSON.stringify({ type: "heard", turn: id, ms: Math.max(0, Date.now() - from) }));
  };
  const socket = new WebSocket(`${base.replace("http", "ws")}/api/voice/call/${callId}/sound${session ? `?access_token=${session}` : ""}`, { origin });
  socket.on("message", (data, binary) => {
    if (binary) {
      const { length } = data as Buffer;
      soundBytes += length;
      for (let at = 0; at + 1 < length; at += 2) loudest = Math.max(loudest, Math.abs((data as Buffer).readInt16LE(at)) / 32_767);
      playsUntil = Math.max(playsUntil, Date.now()) + length / 2 / 24;
      return;
    }
    const frame = JSON.parse(String(data)) as CallFrame;
    frames.push(frame);
    if (frame.type === "words" && frame.who === "bot") wordsCameAt.push({ text: frame.text, at: Date.now() });
    if (frame.type === "voice") playing.push({ id: frame.turn, from: Math.max(playsUntil, Date.now()) });
    if (frame.type === "voice-end") setTimeout(() => tellHeard(playing.filter(({ id }) => id === frame.turn)), playsUntil - Date.now());
    if (frame.type === "stop") {
      tellHeard(playing);
      playsUntil = 0;
    }
  });
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve).once("error", reject); });
  const of = <T extends CallFrame["type"]>(type: T) => frames.filter((frame): frame is Extract<CallFrame, { type: T }> => frame.type === type);
  const hearsToTheEnd = async (part: string) => {
    await expect.poll(() => of("words").some(({ who, text, final }) => who === "bot" && final && text.includes(part)), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => Date.now() > playsUntil + 500, { timeout: 10_000 }).toBe(true);
  };
  const firstHeardAt = (part: string) => wordsCameAt.find(({ text }) => text.includes(part))?.at;
  return { socket, of, firstHeardAt, hearsToTheEnd, soundBytes: () => soundBytes, loudest: () => loudest };
}
