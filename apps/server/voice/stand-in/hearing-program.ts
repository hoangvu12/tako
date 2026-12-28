import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import type { HearingProgramLine } from "../dictation/tinyasr.ts";
import { SPOKEN } from "./spoken.ts";

const WORDS: Readonly<Record<string, readonly string[]>> = {
  en: ["Call", "me", "at", "nine", "and", "bring", "the", "notes."],
  vi: ["Gọi", "cho", "tôi", "lúc", "chín", "giờ", "sáng", "nhé."],
  fr: ["Appelle", "moi", "demain", "matin", "vers", "neuf", "heures", "stp."],
};

const RATE = 16_000;
const STEP = RATE / 10;
const WORD_STEPS = 3;
const PAUSE_STEPS = 8;
const JUDGED_AFTER_SECONDS = [1, 2, 5, 10];

const { values } = parseArgs({ options: {
  pids: { type: "string" }, sure: { type: "string", default: "0.9" }, ended: { type: "string" }, "judges-only-at-the-end": { type: "boolean" },
  model: { type: "string" }, language: { type: "string" }, speech: { type: "string" }, threads: { type: "string" }, languages: { type: "string" }, among: { type: "string" },
} });
for (const file of [values.model, values.speech, ...(values.languages ? [values.languages] : [])]) if (!file || !existsSync(file)) process.exit(2);
if (values.pids) writeFileSync(path.join(values.pids, String(process.pid)), values.language!);

const say = (line: HearingProgramLine) => console.log(JSON.stringify(line));
const spokenAt = (level: number) => Object.entries(SPOKEN).find(([, one]) => Math.abs(one - level) < 500)?.[0];
const heardInSteps: Record<string, number> = {};
let rest = Buffer.alloc(0), steps = 0, loud = 0, quiet = 0, judged = 0, word = 0;
let open: { text: string; start: number; end: number }[] = [];

function judge(): void {
  const spoken = Object.entries(heardInSteps).toSorted(([, a], [, b]) => b - a)[0]?.[0];
  if (spoken && values.among?.split(",").includes(spoken)) say({ type: "language", speech: loud / 10, language: spoken, p: Number(values.sure) });
}

function commit(): void {
  if (open.length) say({ type: "heard", events: [{ type: "commit", words: open }] });
  open = [];
}

function step(pcm: Buffer): void {
  const spoken = spokenAt(Math.max(...new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length))));
  steps += 1;
  if (spoken === "crash") process.exit(3);
  if (!spoken) {
    quiet += 1;
    if (quiet !== PAUSE_STEPS) return;
    commit();
    if (values.ended) say({ type: "heard", events: [{ type: "eou", at: steps / 10, p: Number(values.ended) } ] });
    return;
  }
  quiet = 0;
  loud += 1;
  heardInSteps[spoken] = (heardInSteps[spoken] ?? 0) + 1;
  if (loud % WORD_STEPS === 0) {
    const text = spoken === values.language ? WORDS[spoken]![word++ % WORDS[spoken]!.length]! : "zzz";
    open.push({ text, start: steps / 10 - 0.3, end: steps / 10 });
    say({ type: "heard", events: [{ type: "partial", open: open.slice(0, -1), tail: open.slice(-1) }] });
  }
  if (!values["judges-only-at-the-end"] && loud / 10 >= (JUDGED_AFTER_SECONDS[judged] ?? Infinity)) {
    judged += 1;
    judge();
  }
}

say({ type: "ready" });
process.stdin.on("data", (pcm: Buffer) => {
  rest = Buffer.concat([rest, pcm]);
  for (; rest.length >= STEP * 2; rest = rest.subarray(STEP * 2)) step(rest.subarray(0, STEP * 2));
});
process.stdin.on("end", () => {
  if (loud >= 10 && judged < JUDGED_AFTER_SECONDS.length) judge();
  commit();
  say({ type: "finished" });
});
