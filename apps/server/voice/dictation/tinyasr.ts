import { spawn, type ChildProcessByStdio } from "node:child_process";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

import { TINYASR, type LocalShelf } from "../../local-voice/shelf.ts";
import { HEARING_PROGRAM, LANGUAGE_DETECTOR, SPEECH_DETECTOR } from "../../local-voice/tinyasr-files.ts";
import { codeOf } from "../../local-voice/tinyasr-languages.ts";
import { CallRefused } from "../contract.ts";
import { baseLanguage } from "../languages.ts";
import { jsonIn } from "../service-socket.ts";
import type { DictationEvent, DictationLine, DictationService } from "./contract.ts";
import { joined } from "./live-line.ts";

const LAST_LANGUAGE = "last-language";
const THREADS = Math.min(4, availableParallelism());
const SURE_AFTER_SPEECH: ReadonlyArray<[seconds: number, probability: number]> = [[10, 0.5], [5, 0.6], [2, 0.75], [1, 0.85]];
const SPEECH_AT_LAST_JUDGEMENT = SURE_AFTER_SPEECH[0]![0];
const BYTES_A_SECOND = 32_000;
const MOST_KEPT_BYTES = 60 * BYTES_A_SECOND;

const PROGRAMS_CODE: Readonly<Record<string, string>> = { nb: "no-Bokmål", nn: "no-Nynorsk", kmr: "ku-Kurmanji", ckb: "ku-Sorani" };

const forProgram = (code: string): string => PROGRAMS_CODE[code] ?? code;

interface Word {
  text: string;
  start: number;
  end: number;
  join?: boolean;
}

type Heard =
  | { type: "commit" | "replace"; words: Word[] }
  | { type: "partial"; open: Word[]; tail: Word[] }
  | { type: "eou"; at: number; p: number };

export type HearingProgramLine =
  | { type: "ready" }
  | { type: "finished" }
  | { type: "heard"; events: Heard[] }
  | { type: "language"; speech: number; language: string; p: number };

export interface HearingProgram {
  command: string;
  before: readonly string[];
}

type Running = ChildProcessByStdio<Writable, Readable, null>;

const bytesIn = (sound: readonly Uint8Array[]): number => sound.reduce((bytes, pcm) => bytes + pcm.byteLength, 0);
const written = (words: readonly Word[]): string => words.reduce((text, word) => word.join ? text + word.text : joined([text, word.text]), "");

function isSure(speech: number, p: number): boolean {
  const needed = SURE_AFTER_SPEECH.find(([seconds]) => speech >= seconds)?.[1];
  return needed !== undefined && p >= needed;
}

class Reading {
  readonly code: string;
  readonly replaysUntil: number;
  private readonly program: Running;
  private settled: Word[] = [];
  private open: Word[] = [];

  constructor(code: string, program: Running, replayed: readonly Uint8Array[], on: { line(line: HearingProgramLine): void; stopped(): void }) {
    this.code = code;
    this.program = program;
    this.replaysUntil = bytesIn(replayed) / BYTES_A_SECOND;
    program.on("error", on.stopped);
    program.stdin.on("error", () => {});
    for (const pcm of replayed) this.sound(pcm);
    createInterface({ input: program.stdout }).on("line", (text) => {
      const line = jsonIn<HearingProgramLine>(Buffer.from(text));
      if (line) on.line(line);
    }).on("close", on.stopped);
  }

  hear(event: Heard): void {
    if (event.type === "partial") this.open = [...event.open, ...event.tail];
    if (event.type === "replace") this.settled = event.words;
    if (event.type !== "commit") return;
    this.settled.push(...event.words);
    const until = event.words.at(-1)?.end ?? 0;
    this.open = this.open.filter(({ start }) => start >= until);
  }

  get words(): { settled: string; loose: string } {
    return { settled: written(this.settled), loose: written(this.open) };
  }

  sound(pcm: Uint8Array): void {
    this.program.stdin.write(pcm);
  }

  finish(): void {
    this.program.stdin.end();
  }

  stop(): void {
    this.program.kill("SIGKILL");
  }
}

function savedLanguage(shelf: Pick<LocalShelf, "file">): string | undefined {
  try {
    return readFileSync(shelf.file(LAST_LANGUAGE), "utf8");
  } catch {
    return undefined;
  }
}

export function createTinyAsrDictation({ shelf, program = { command: shelf.file(HEARING_PROGRAM), before: [] } }: { shelf: Pick<LocalShelf, "isReady" | "runsHere" | "file" | "write">; program?: HearingProgram }): DictationService {
  const remember = (code: string) => {
    if (code === savedLanguage(shelf)) return;
    try {
      shelf.write(LAST_LANGUAGE, code);
    } catch (error) {
      console.warn("the last language heard could not be saved", error);
    }
  };

  const fileFor = (code: string): string | undefined => {
    const model = TINYASR.find(({ id, languages }) => languages.includes(code) && shelf.isReady(id));
    return model && shelf.file(model.files[0]!.unzipsTo!.path);
  };
  const start = (code: string, file: string, among: readonly string[]): Running => spawn(program.command, [
    ...program.before, "--model", file, "--language", forProgram(code), "--speech", shelf.file(SPEECH_DETECTOR[0].unzipsTo.path), "--threads", String(THREADS),
    ...(among.length > 1 ? ["--languages", shelf.file(LANGUAGE_DETECTOR[0].unzipsTo.path), "--among", among.map(forProgram).join(",")] : []),
  ], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });

  return {
    id: "local",
    words: "live",
    takesVocabulary: () => false,
    open: ({ language, likelyLanguages = [] }, on, signal) => new Promise<DictationLine>((resolve, reject) => {
      const here = [...new Set(TINYASR.filter(({ id }) => shelf.isReady(id)).flatMap(({ languages }) => languages))];
      const isGuessed = language === "auto", last = savedLanguage(shelf);
      const expected = [...new Set((isGuessed ? [last && here.includes(last) ? last : "", ...likelyLanguages] : [language]).flatMap((one) => codeOf(one) ?? []))];
      const first = isGuessed ? expected.find((code) => here.includes(code)) ?? here[0] : expected.find((code) => here.includes(code));
      const among = isGuessed ? [...new Set([...expected, ...here])] : [];
      let keptUntilSure: Uint8Array[] | null = among.length > 1 ? [] : null;
      let reading: Reading | undefined, isOpen = false, finishing = false, over = false;

      const end = (event?: Extract<DictationEvent, { type: "done" | "failed" }>) => {
        if (over) return;
        over = true;
        keptUntilSure = null;
        signal.removeEventListener("abort", abort);
        reading?.stop();
        if (!isOpen) return reject(new CallRefused("service", "the hearing program did not start"));
        if (event) on(event);
      };
      const abort = () => end();
      const lacks = (missing: string) => end({ type: "failed", why: "nothing-set-up", missingLanguage: baseLanguage(missing) });
      const read = (code: string, file: string, replayed: readonly Uint8Array[], mayTurnOutToBe: readonly string[]) => {
        try {
          const now: Reading = reading = new Reading(code, start(code, file, mayTurnOutToBe), replayed, {
            line: (line) => { if (!over && now === reading) receive(line, now); },
            stopped: () => { if (!over && now === reading) end({ type: "failed", why: "service" }); },
          });
          if (finishing) now.finish();
        } catch (error) {
          console.warn("the hearing program could not be started", error);
          end({ type: "failed", why: "service" });
        }
      };
      const judge = ({ speech, language: spoken, p }: Extract<HearingProgramLine, { type: "language" }>, from: Reading) => {
        const kept = keptUntilSure, code = among.find((one) => forProgram(one) === spoken), sure = isSure(speech, p);
        if (sure || speech >= SPEECH_AT_LAST_JUDGEMENT) keptUntilSure = null;
        if (!kept || !sure || !code || code === from.code) return;
        const file = fileFor(code);
        if (!file) return lacks(code);
        from.stop();
        read(code, file, kept, []);
      };
      const receive = (line: HearingProgramLine, from: Reading) => {
        if (line.type === "language") return judge(line, from);
        if (line.type === "finished") {
          const { settled, loose } = from.words, text = joined([settled, loose]);
          if (text) remember(from.code);
          return end({ type: "done", text });
        }
        if (line.type === "ready") {
          if (isOpen) return;
          isOpen = true;
          return resolve(theLine);
        }
        for (const event of line.events) from.hear(event);
        if (line.events.some(({ type }) => type !== "eou")) on({ type: "words", ...from.words });
        for (const event of line.events) if (event.type === "eou" && event.at > from.replaysUntil) on({ type: "sentence-ended", probability: event.p });
      };
      const theLine: DictationLine = {
        sound: (pcm) => {
          if (over || finishing) return;
          keptUntilSure?.push(pcm);
          if (keptUntilSure && bytesIn(keptUntilSure) > MOST_KEPT_BYTES) keptUntilSure = null;
          reading?.sound(pcm);
        },
        finish: () => {
          if (over || finishing) return;
          finishing = true;
          reading?.finish();
        },
        cancel: () => end(),
      };
      const refuse = (how: () => void) => {
        isOpen = true;
        resolve(theLine);
        queueMicrotask(how);
      };

      if (signal.aborted) return reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (!TINYASR.some(({ id }) => shelf.runsHere(id))) return refuse(() => end({ type: "failed", why: "nothing-set-up", cannotRunHere: true }));
      const file = first && fileFor(first);
      if (!file) return refuse(() => lacks(isGuessed ? expected[0] ?? "en" : language));
      read(first, file, [], among);
    }),
  };
}
