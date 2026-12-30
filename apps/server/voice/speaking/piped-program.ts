import { spawn } from "node:child_process";
import { EventEmitter, on } from "node:events";
import { createInterface } from "node:readline";

import { CallRefused } from "../contract.ts";
import type { StartedProgram } from "./kept-program.ts";

const BETWEEN_FIELDS = "\x1f", END_OF_REQUEST = "\0", HEAD_BYTES = 9;
const READY_WITHIN_MS = 60_000;

const withoutSeparators = (field: string) => field.replaceAll(BETWEEN_FIELDS, " ").replaceAll(END_OF_REQUEST, " ");

export class ProgramEnded extends CallRefused {
  constructor(detail: string) { super("service", detail); }
}

export class ProgramStopped extends CallRefused {
  constructor() { super("service", "the program was stopped"); }
}

export interface Piped {
  readyWith: readonly string[];
  ask(kind: string, fields: readonly string[], signal: AbortSignal): AsyncGenerator<Uint8Array, string>;
}

export function startPiped([program, ...given]: readonly [string, ...string[]], { name, log }: { name: string; log(line: string): void }): StartedProgram<Piped> {
  const ending = new AbortController(), asked = new Map<number, EventEmitter>();
  const running = spawn(program, given, { env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  running.stdin.on("error", () => {});
  let why = "", kept = Buffer.alloc(0), next = 1, isStopped = false;
  const ended = (how: string) => isStopped ? new ProgramStopped() : new ProgramEnded(how);
  running.once("error", (error) => { why = String(error); });
  createInterface({ input: running.stderr }).on("line", (line) => { why = line || why; });

  const ready = new Promise<Piped>((resolve, reject) => {
    const refuse = (error: Error) => {
      clearTimeout(late);
      reject(error);
    };
    const late = setTimeout(() => {
      refuse(new ProgramEnded("the program was not ready in time"));
      running.kill();
    }, READY_WITHIN_MS);
    const answered = (kind: string, id: number, payload: Buffer) => {
      if (kind === "R") {
        clearTimeout(late);
        resolve({ readyWith: payload.toString().split(BETWEEN_FIELDS), ask });
      } else asked.get(id)?.emit("answer", kind, payload);
    };
    running.stdout.on("data", (chunk: Buffer) => {
      kept = Buffer.concat([kept, chunk]);
      while (kept.length >= HEAD_BYTES && kept.length >= HEAD_BYTES + kept.readUInt32LE(5)) {
        const end = HEAD_BYTES + kept.readUInt32LE(5);
        answered(String.fromCharCode(kept[0]!), kept.readUInt32LE(1), kept.subarray(HEAD_BYTES, end));
        kept = kept.subarray(end);
      }
    });
    running.once("close", () => refuse(ended(why || "the program ended before it was ready")));
  });
  ready.catch(() => {});

  const gone = new Promise<void>((resolve) => running.once("close", (code, signal) => {
    if (!ending.signal.aborted) log(`the ${name} program ended (${signal ?? code}): ${why}`);
    ending.abort();
    for (const one of asked.values()) one.emit("error", ended(`the program ended (${signal ?? code})`));
    resolve();
  }));

  const send = (kind: string, id: number, fields: readonly string[] = []) => running.stdin.write([kind, id, ...fields.map(withoutSeparators)].join(BETWEEN_FIELDS) + END_OF_REQUEST);

  async function* ask(kind: string, fields: readonly string[], signal: AbortSignal): AsyncGenerator<Uint8Array, string> {
    if (ending.signal.aborted) throw ended("the program has ended");
    const id = next++, answers = new EventEmitter(), heard = on(answers, "answer", { signal });
    asked.set(id, answers);
    let isDone = false;
    send(kind, id, fields);
    try {
      for await (const [answer, payload] of heard as AsyncIterable<[string, Buffer]>) {
        isDone = answer !== "S";
        if (answer === "S") yield payload;
        else if (answer === "D") return payload.toString();
        else throw new CallRefused("service", payload.toString());
      }
      throw ended("the program stopped answering");
    } finally {
      asked.delete(id);
      if (!isDone) send("stop", id);
    }
  }

  return {
    ready,
    hasEnded: () => ending.signal.aborted,
    end: async () => {
      isStopped = true;
      ending.abort();
      running.kill();
      await gone;
    },
  };
}
