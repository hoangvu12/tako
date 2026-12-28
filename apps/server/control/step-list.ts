import { hasPlaceholder } from "../secret-placeholders.ts";
import { recordsText } from "../records-block.ts";
import { isNewQuestion, isThing, WENT_AWAY, type Acted } from "../browser/control-step.ts";
import type { Found, ListedThing, Scene, Thing } from "../browser/page-things.ts";
import { runScript, SCRIPT_LIMITS, type ScriptStep, type StepAnswer } from "../computers/code-mode/run-script.ts";
import type { ToolResult } from "../computers/code-mode/script-tool.ts";
import { StepFailed, type AnswerToDialog, type Numbered, type Place, type Screen } from "./screen.ts";
import type { Step } from "./control-tool.ts";

const TRIES = 3, THING_WAIT_MS = 2_500, LONGEST_LOOK_MS = 1_000, WAIT_S = 10, BUSY_WAIT_MS = 60_000;
const NEW_LINES_CHARS = 3_000, GONE_LINES_CHARS = 800, THINGS_CHARS = 5_000, READ_CHARS = 6_000;
const QUESTION = "at a question that was not there before";

export interface Listed { page: number; things: ReadonlyMap<number, ListedThing> }

const quoted = (text: string) => JSON.stringify(text);
const inOneLine = (text: string) => text.replace(/\s+/gu, " ").trim();

const labelOf = (step: Step) => [
  step.do, step.name && quoted(step.name), step.number && `number ${step.number}`, step.x !== undefined && `at ${step.x},${step.y}`, step.near && `near ${quoted(step.near)}`,
  ["choose", "key", "wait", "scroll"].includes(step.do) && step.text && quoted(step.text), step.url,
].filter(Boolean).join(" ");

function onlyIn(lines: readonly string[], others: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const line of others) left.set(line, (left.get(line) ?? 0) + 1);
  return lines.filter((line) => { const count = left.get(line) ?? 0; left.set(line, count - 1); return count <= 0; });
}

function cut(lines: readonly string[], chars: number): string[] {
  const kept: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length > chars) return [...kept, `and ${lines.length - kept.length} more`];
    kept.push(line);
    size += line.length;
  }
  return kept;
}

const thingLine = ({ number, kind, name, value, state, near }: ListedThing) => [
  number, kind, quoted(name), value && `= ${quoted(value)}`, state && `[${state}]`, near && `${name ? "near" : "no name, beside"} ${quoted(near)}`,
].filter(Boolean).join(" ");

function whyNot(found: Exclude<Found, { is: "thing" | "place" }>): string {
  switch (found.is) {
    case "several": return `${found.count} things have exactly this name, beside: ${found.beside.map(quoted).join(", ")}; say near, or its number`;
    case "outdated": return "that number is out of date";
    case "other": return `not pressed, ${quoted(found.name)} is at that place`;
    case "missing": return `nothing with exactly this name is there${found.similar.length ? `; there is ${found.similar.map(quoted).join(", ")}` : ""}`;
  }
}

class NewQuestion extends Error {}

export class StepRunner {
  readonly #screen: Screen;
  readonly #signal: AbortSignal;
  readonly #deadline: number;
  #question: string | null;
  #listed: Listed;

  constructor({ screen, signal, deadline, question, listed }: { screen: Screen; signal: AbortSignal; deadline: number; question: string | null; listed: Listed }) {
    this.#screen = screen; this.#signal = signal; this.#deadline = deadline; this.#question = question; this.#listed = listed;
  }

  #checkTime(): void {
    if (this.#signal.aborted) throw new StepFailed("the call ended", { endsList: true });
    if (Date.now() >= this.#deadline) throw new StepFailed("the time for one call is over; give the rest of the steps again", { endsList: true });
  }

  #seen(question: string | null, isInQuestion = false): void {
    if (question && isNewQuestion(question, this.#question) && !isInQuestion) throw new NewQuestion(question);
    this.#question = question;
  }

  #wanted(step: Step): Numbered {
    const { name, kind, near, number, x, y } = step;
    if (number === undefined) return { name, kind, near, x, y };
    const thing = this.#listed.things.get(number);
    if (!thing) throw new StepFailed("that number is not in the last answer");
    return { number, page: this.#listed.page, name: thing.name, beside: thing.near };
  }

  async #locate(step: Step): Promise<Thing | Place> {
    if (!step.name && step.number === undefined && step.x === undefined && !(step.near && step.kind)) throw new StepFailed("name is missing");
    const wanted = this.#wanted(step), until = Date.now() + THING_WAIT_MS;
    for (;;) {
      this.#checkTime();
      const { found, question, isBusy } = await this.#screen.find(wanted, Math.max(0, Math.min(LONGEST_LOOK_MS, until - Date.now())), this.#question);
      this.#seen(question, found.is === "place" || found.is === "thing" && found.isInQuestion);
      if (found.is === "place") return found;
      if (found.is === "thing" && !found.off) return found.thing;
      if (found.is !== "thing" && found.is !== "missing") throw new StepFailed(whyNot(found));
      if (Date.now() >= until && !isBusy || Date.now() >= until + 3 * THING_WAIT_MS) throw new StepFailed(found.is === "thing" ? "it is switched off" : whyNot(found));
    }
  }

  async #wait({ text, seconds = WAIT_S }: Step): Promise<string> {
    if (!text) throw new StepFailed("text is missing");
    const started = Date.now(), most = seconds * 1_000;
    for (;;) {
      this.#checkTime();
      const left = started + most - Date.now(), { shows, isBusy } = await this.#screen.shows(text, Math.max(0, Math.min(LONGEST_LOOK_MS, left > 0 ? left : LONGEST_LOOK_MS)));
      if (shows) return "done";
      if (Date.now() - started >= most && (!isBusy || Date.now() - started >= BUSY_WAIT_MS)) throw new StepFailed("that text did not show");
    }
  }

  #said({ isKnown, said, now }: Acted, more = ""): string {
    return [isKnown ? `done${more}` : "not known", said, now === undefined ? "" : `the field now shows ${quoted(now)}`].filter(Boolean).join(", ");
  }

  async run(step: Step): Promise<string> {
    this.#checkTime();
    const screen = this.#screen, answer = { ...(step.dialog ? { dialog: step.dialog } : {}), ...(step.promptText === undefined ? {} : { promptText: step.promptText }) };
    switch (step.do) {
      case "open": if (!step.url) throw new StepFailed("url is missing"); return this.#said(await screen.open(step.url));
      case "wait": return this.#wait(step);
      case "scroll": return this.#said(await screen.scroll(step.text === "up" ? "up" : "down"));
      case "read": {
        const text = await screen.read(step.near);
        if (text === null) throw new StepFailed("that text is not there");
        return `= ${text.slice(0, READ_CHARS)}`;
      }
      case "key": {
        const key = step.text ?? step.name;
        if (!key) throw new StepFailed("text is missing: the key");
        this.#seen((await screen.find({}, 0, this.#question)).question);
        return this.#said(await screen.key(key, answer));
      }
      case "script": return this.#script(step.text ?? "");
      default: return this.#actOnWhatIsThereNow(step, answer);
    }
  }

  async #actOnWhatIsThereNow(step: Step, answer: AnswerToDialog): Promise<string> {
    for (let tries = 1; ; tries++) {
      try { return await this.#act(step, await this.#locate(step), answer); }
      catch (error) {
        const isRedrawn = error instanceof StepFailed && error.message === WENT_AWAY && step.number === undefined;
        if (!isRedrawn || tries === TRIES) throw error;
      }
    }
  }

  async #act(step: Step, at: Thing | Place, answer: AnswerToDialog): Promise<string> {
    const screen = this.#screen, thing = isThing(at) ? at : null, text = step.text ?? "";
    if (step.do === "type") {
      const acted = await screen.type(at, text), isAsAsked = acted.now === undefined || inOneLine(acted.now) === inOneLine(text) || hasPlaceholder(text);
      return this.#said(isAsAsked ? { ...acted, now: undefined } : acted);
    }
    if (step.do === "choose") {
      if (!thing) throw new StepFailed("there is no list at that place");
      return this.#said(await screen.choose(thing, text, answer));
    }
    const pressed = thing ? thing.name === step.name ? "" : `, pressed ${thing.name ? quoted(thing.name) : `the thing without a name beside ${quoted(thing.beside)}`}` : `, pressed the place ${at.x},${at.y}`;
    return this.#said(await screen.press(at, answer), pressed);
  }

  async question(): Promise<string | null> {
    this.#question = (await this.#screen.find({}, 0, this.#question)).question;
    return this.#question;
  }

  async #list(): Promise<ListedThing[]> {
    const scene = await this.#screen.scene();
    this.#listed = listedIn(scene);
    return scene.things;
  }

  async #script(script: string): Promise<string> {
    const unclear: string[] = [];
    let asked: NewQuestion | null = null;
    const runStep = async ({ command, args }: ScriptStep): Promise<StepAnswer> => {
      try {
        this.#checkTime();
        if (command === "list") return { ok: true, value: await this.#list() };
        if (command === "question") return { ok: true, value: await this.question() };
        const step = { ...args, do: command } as Step, said = await this.run(step);
        if (said.startsWith("not known")) unclear.push(`${labelOf(step)}: ${said}`);
        return { ok: true, value: command === "read" ? said.slice(2) : said };
      } catch (error) {
        if (error instanceof NewQuestion) { asked = error; return { ends: "A question is open that was not there before." }; }
        if (error instanceof StepFailed && error.endsList) return { ends: error.message };
        if (error instanceof StepFailed) return { ok: false, error: error.message };
        throw error;
      }
    };
    const timeoutMs = Math.max(1_000, Math.min(SCRIPT_LIMITS.maxMs, this.#deadline - Date.now()));
    const { ok, text } = await runScript({ script, commands: "control", timeoutMs, signal: this.#signal, runStep });
    const told = [...unclear, text].join("\n");
    if (asked) throw asked;
    if (!ok) throw new StepFailed(told);
    return told;
  }
}

const NOTHING_LISTED: Listed = { page: 0, things: new Map() };
export const listedIn = (scene: Scene): Listed => ({ page: scene.page, things: new Map(scene.things.map((thing) => [thing.number, thing])) });

export async function runStepList({ screen, steps, listed = NOTHING_LISTED, signal, budgetMs }: { screen: Screen; steps: readonly Step[]; listed?: Listed; signal: AbortSignal; budgetMs: number }): Promise<{ result: ToolResult; listed: Listed }> {
  const first = await screen.scene(), runner = new StepRunner({ screen, signal, deadline: Date.now() + budgetMs, question: first.question, listed });
  const said: string[] = [];
  let stopped = "", done = 0;
  for (const [index, step] of steps.entries()) {
    const label = `${index + 1} ${step.do === "script" ? "script" : labelOf(step)}`;
    try {
      said.push(`${label}: ${await runner.run(step)}`);
      done++;
    } catch (error) {
      if (error instanceof NewQuestion) { stopped = QUESTION; break; }
      if (!(error instanceof StepFailed)) throw error;
      said.push(`${label}: FAILED, ${error.message}`);
      stopped = "at the failed step";
      break;
    }
  }
  const last = await screen.scene(), hasFailed = stopped !== "" && stopped !== QUESTION, notRun = steps.length - done - (hasFailed ? 1 : 0);
  const came = onlyIn(last.lines, first.lines), went = last.address === first.address ? onlyIn(first.lines, last.lines) : [];
  const shows = [
    last.question && `Question open now: ${last.question}`,
    `Now at ${last.address} ${quoted(last.title)}`,
    came.length && `Appeared: ${cut(came, NEW_LINES_CHARS).join(" | ")}`,
    went.length && `Went: ${cut(went, GONE_LINES_CHARS).join(" | ")}`,
    `Can be pressed or filled now:\n${cut(last.things.map(thingLine), THINGS_CHARS).join("\n") || "nothing"}${last.leftOut ? `\nand ${last.leftOut} more` : ""}`,
  ].filter(Boolean).join("\n");
  const picture = hasFailed || last.isThin ? await screen.picture() : null;
  const head = [stopped && `Stopped ${stopped}.${notRun > 0 ? ` Not run: the last ${notRun} ${notRun === 1 ? "step" : "steps"}.` : ""}`, ...screen.takeNotes()].filter(Boolean).join("\n");
  const text = [head, recordsText(screen.source, [...said, shows].join("\n"))].filter(Boolean).join("\n");
  return {
    listed: listedIn(last),
    result: { content: [{ type: "text", text }, ...(picture ? [{ type: "image" as const, ...picture }] : [])], ...(hasFailed ? { isError: true } : {}) },
  };
}
