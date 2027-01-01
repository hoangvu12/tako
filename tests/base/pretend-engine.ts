import { chmodSync, copyFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { EngineAi } from "./person.ts";
import type { PretendAi, Turn } from "./pretend-ai.ts";
import { findsTool, usesTool, type ToolServer } from "./tool-servers.ts";
import { onRedTell } from "./witness.ts";

export type Words = Record<string, unknown>;
export interface Started { words: string[]; startedIn: string; env: Record<string, string>; ends: AbortSignal }
export interface Session { id: string; programEnds: AbortSignal; model: string; worksIn: string; tools: ToolServer[] }
export interface Speaks { says(text: string): void; mayRun(command: string): Promise<boolean>; reports?(tool: string): void }

const LAST_LINES = 18, LINE_LENGTH = 260;

class TurnInAnEngine implements Turn {
  readonly signedInAs = "";
  readonly isInFastMode = false;
  readonly heard: string;
  readonly knows: string;
  readonly worksIn: string;
  readonly mayRun: (command: string) => Promise<boolean>;
  readonly #tools: ToolServer[];
  readonly #speaks: Speaks;
  readonly #ai: PretendAi;
  readonly #isStopped: AbortSignal;
  readonly #notes: (used: string) => void;

  constructor(heard: string, knows: string, { worksIn, tools }: Session, speaks: Speaks, ai: PretendAi, isStopped: AbortSignal, notes: (used: string) => void) {
    this.heard = heard;
    this.knows = knows;
    this.worksIn = worksIn;
    this.mayRun = speaks.mayRun;
    this.#speaks = speaks;
    this.#tools = tools;
    this.#ai = ai;
    this.#isStopped = isStopped;
    this.#notes = notes;
  }

  writes(): void {
    throw new Error("the pretend programs do not write in pieces yet");
  }

  async uses(tool: string, input: Record<string, unknown>): Promise<string> {
    const [name, given, server] = await this.#findsTheWayTo(tool, input);
    const { content } = await this.#ai.waitsFor(tool, usesTool(server, name, given, this.#isStopped)), answer = content.map(({ text }) => text).join("\n");
    this.#speaks.reports?.(tool);
    this.#notes(`${tool} ${answer}`);
    return answer;
  }

  async #findsTheWayTo(tool: string, input: Record<string, unknown>): Promise<[string, Record<string, unknown>, ToolServer]> {
    const server = await findsTool(this.#tools, tool, this.#isStopped);
    if (server) return [tool, input, server];
    const serverThatListsOnlyAFew = await findsTool(this.#tools, "use_tool", this.#isStopped);
    if (serverThatListsOnlyAFew) return ["use_tool", { name: tool, arguments: input }, serverThatListsOnlyAFew];
    throw new Error(`Tako gave this turn no tool ${tool}`);
  }

  async says(text: string): Promise<void> {
    if (await findsTool(this.#tools, "send_message", this.#isStopped)) await this.uses("send_message", { text, end_turn: true });
    else this.#speaks.says(text);
  }
}

export abstract class PretendEngine {
  abstract readonly program: string;
  abstract readonly chosen: EngineAi;
  readonly instances: Record<string, unknown> = {};
  protected ai!: PretendAi;
  readonly #heardIn = new Map<string, string>();
  readonly #turns = new Map<string, AbortController>();
  readonly #lines: string[] = [];
  readonly #door = createServer({ allowHalfOpen: true }, (caller) => void this.#answers(caller).catch((error: Error) => {
    const theServerEndedTheProgram = error === caller.errored;
    if (!theServerEndedTheProgram) this.ai.refuses(error);
  }).finally(() => caller.end()));

  async movesInto(programs: string, _home: string, ai: PretendAi): Promise<void> {
    this.ai = ai;
    onRedTell(() => `The last lines of ${this.program}:\n${this.#lines.slice(-LAST_LINES).join("\n") || "none"}`);
    const program = join(programs, this.program);
    await new Promise<void>((resolve) => this.#door.listen(0, "127.0.0.1", resolve));
    writeFileSync(`${program}.port`, String((this.#door.address() as AddressInfo).port));
    copyFileSync(fileURLToPath(new URL("pretend-engine.mjs", import.meta.url)), program);
    chmodSync(program, 0o755);
  }

  closes(): void {
    this.#door.close();
  }

  protected abstract saysAtOnce(words: string[]): string | undefined;
  protected abstract talks(started: Started, hears: AsyncIterable<Words>, says: (words: Words) => void): Promise<void>;

  protected opensSession(id: string): void {
    this.#heardIn.set(id, "");
  }

  protected async takesTurn(session: Session, said: string, speaks: Speaks): Promise<"ended" | "stopped"> {
    const running = this.#turns.get(session.id);
    if (running && !running.signal.aborted) throw new Error(`${this.program} was given "${said.slice(-80)}" while it still works on something else`);
    const stop = new AbortController(), heard = `${this.#heardIn.get(session.id)}\n${said}`;
    this.#heardIn.set(session.id, heard);
    this.#turns.set(session.id, stop);
    session.programEnds.addEventListener("abort", () => stop.abort());
    const isStopped = new Promise<"stopped">((resolve) => stop.signal.addEventListener("abort", () => resolve("stopped")));
    const turn = new TurnInAnEngine(said, heard, session, speaks, this.ai, stop.signal, (used) => this.#notes("used", used));
    const answers = async () => {
      await turn.says(await this.ai.answerTo(session.model, said)(turn));
      return "ended" as const;
    };
    const ended = await Promise.race([answers().catch((error: Error) => { if (stop.signal.aborted) return "stopped" as const; throw error; }), isStopped]);
    if (this.#turns.get(session.id) === stop) this.#turns.delete(session.id);
    return ended;
  }

  protected isStopped(session: string): void {
    this.#turns.get(session)?.abort();
  }

  async #answers(caller: Socket): Promise<void> {
    caller.on("error", () => {});
    caller.on("data", (piece: Buffer) => { this.ai.everythingGiven += piece.toString(); });
    const lines = createInterface({ input: caller })[Symbol.asyncIterator]();
    const first = await lines.next();
    if (first.done) return;
    const started = JSON.parse(first.value) as Omit<Started, "ends">, saidAtOnce = this.saysAtOnce(started.words);
    this.#notes("started", started.words.join(" "));
    if (saidAtOnce !== undefined) return void caller.write(saidAtOnce);
    const program = new AbortController();
    await this.talks({ ...started, ends: program.signal }, this.#hears(lines), (words) => {
      const line = JSON.stringify(words);
      this.#notes("said", line);
      caller.write(`${line}\n`);
    }).finally(() => program.abort());
  }

  async *#hears(lines: AsyncIterator<string>): AsyncGenerator<Words> {
    for (let line = await lines.next(); !line.done; line = await lines.next()) {
      this.#notes("heard", line.value);
      yield JSON.parse(line.value) as Words;
    }
  }

  #notes(how: "started" | "heard" | "said" | "used", line: string): void {
    this.#lines.push(`${(performance.now() / 1000).toFixed(1)} ${how} ${line.slice(0, LINE_LENGTH)}`);
  }
}
