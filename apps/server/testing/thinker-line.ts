import { expect } from "vite-plus/test";

import type { ThinkerEvent, ThinkerLine } from "../voice/thinking/contract.ts";

export async function hearOn(line: ThinkerLine, said: string, answer = "It is under way.") {
  const calls: Array<{ name: string; args: unknown }> = [];
  let text = "";
  await line.reply(said, (event) => {
    if (event.type === "text") text += event.delta;
    if (event.type === "tool") {
      calls.push({ name: event.name, args: event.args });
      event.answer(answer);
    }
  }, new AbortController().signal);
  return { text, calls };
}

export async function talkOverOn(line: ThinkerLine, said: string, when: (event: ThinkerEvent) => boolean, next: string, beforeNext = async () => {}) {
  const stop = new AbortController();
  let text = "";
  const reply = line.reply(said, (event) => {
    if (event.type === "text") text += event.delta;
    if (when(event)) stop.abort();
  }, stop.signal);
  await expect(reply).rejects.toMatchObject({ name: "AbortError" });
  const atStop = text;
  await beforeNext();
  const answer = await hearOn(line, next);
  expect(text).toBe(atStop);
  return { said: text, answer };
}

export async function firstWordsAfterMs(line: ThinkerLine, said: string): Promise<number> {
  const asked = performance.now();
  let after = Infinity;
  await line.reply(said, ({ type }) => { if (type === "text") after = Math.min(after, performance.now() - asked); }, new AbortController().signal);
  return after;
}

export function isAlive(pid: number): boolean {
  try { return process.kill(pid, 0); } catch { return false; }
}
