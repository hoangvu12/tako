import { hasPlaceholder } from "../secret-placeholders.ts";
import { recordsText } from "../records-block.ts";
import { isNewQuestion, isThing, WENT_AWAY, type Acted } from "../browser/control-step.ts";
import { HIDDEN_VALUE, type Found, type ListedThing, type Scene, type Thing } from "../browser/page-things.ts";
import type { JobRun } from "./jobs/run-job.ts";
import { runScript, SCRIPT_LIMITS, type ScriptStep, type StepAnswer } from "../computers/code-mode/run-script.ts";
import type { ToolResult } from "../computers/code-mode/script-tool.ts";
import { StepFailed, type How, type Numbered, type Place, type Screen } from "./screen.ts";
import type { Step } from "./control-tool.ts";
import { onlyNew, type Recorder } from "./jobs/recorder.ts";
import { inOneLine } from "./words.ts";

const TRIES = 3, THING_WAIT_MS = 2_500, LONGEST_LOOK_MS = 1_000, WAIT_S = 10, BUSY_WAIT_MS = 60_000;
const NEW_LINES_CHARS = 3_000, GONE_LINES_CHARS = 800, THINGS_CHARS = 5_000, READ_CHARS = 6_000, TYPED_CHARS = 200;
const TURNS_ON_AND_OFF = /check|switch|toggle/iu;
const QUESTION = "at a question that was not there before";

export const SHOWS_OTHER_TEXT = "the field now shows";

export interface Listed { page: number; things: ReadonlyMap<number, ListedThing> }

const quoted = (text: string) => JSON.stringify(text);

const labelOf = (step: Step) => [
  step.do, step.name && quoted(step.name), step.number && `number ${step.number}`, step.x !== undefined && `at ${step.x},${step.y}`, step.near && `near ${quoted(step.near)}`,
  ["choose", "key", "wait", "scroll"].includes(step.do) && step.text && quoted(step.text), step.url,
].filter(Boolean).join(" ");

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

const howOf = (step: Step): How => ({ answer: { ...(step.dialog ? { dialog: step.dialog } : {}), ...(step.promptText === undefined ? {} : { promptText: step.promptText }) }, isReal: step.headed === true });

class NewQuestion extends Error {}

interface RunnerSetup { screen: Screen; signal: AbortSignal; deadline: number; question: string | null; listed: Listed; recorder: Recorder }

const PROGRESS = /(?:…|\.\.\.)$/u, PROGRESS_WORDS = 4, PROGRESS_MS = 2_500, PROGRESS_POLL_MS = 60;
function isInProgress({ lines, things }: Scene, before: Scene | undefined): boolean {
  const names = new Set(things.map(({ name }) => name));
  return before !== undefined && onlyNew(lines, before.lines).some((line) => PROGRESS.test(line) && line.split(" ").length <= PROGRESS_WORDS && !names.has(line));
}
async function afterProgress(screen: Screen, scene: Scene, before: Scene | undefined): Promise<Scene> {
  let now = scene;
  for (const end = Date.now() + PROGRESS_MS; isInProgress(now, before) && Date.now() < end; now = await screen.scene()) await new Promise((resolve) => setTimeout(resolve, PROGRESS_POLL_MS));
  return now;
}

export class StepRunner {
  readonly #screen: Screen;
  readonly #signal: AbortSignal;
  readonly #deadline: number;
  readonly #recorder: Recorder;
  #question: string | null;
  #listed: Listed;
  hasFreshPage = false;

  constructor({ screen, signal, deadline, question, listed, recorder }: RunnerSetup) {
    this.#screen = screen; this.#signal = signal; this.#deadline = deadline; this.#question = question; this.#listed = listed; this.#recorder = recorder;
  }

  async #recorded(step: Step, at: Thing | Place | null, act: () => Promise<Acted>, wasOn?: boolean): Promise<Acted> {
    const before = await this.#screen.scene(true), thing = at && isThing(at) ? at : null;
    this.#recorder.close(before);
    const drawing = at && !thing?.name ? await this.#screen.drawnAt(at) : null, answer = await act();
    this.#recorder.add({ step, thing, place: at && !thing ? at as Place : null, drawing, before, isKnown: answer.isKnown, isSecret: answer.now === HIDDEN_VALUE, ...(wasOn === undefined ? {} : { wasOn }) });
    return answer;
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

  async #wait({ text, seconds = WAIT_S }: Step): Promise<Acted> {
    if (!text) throw new StepFailed("text is missing");
    const started = Date.now(), most = seconds * 1_000;
    for (;;) {
      this.#checkTime();
      const left = started + most - Date.now(), { shows, isBusy } = await this.#screen.shows(text, Math.max(0, Math.min(LONGEST_LOOK_MS, left > 0 ? left : LONGEST_LOOK_MS)));
      if (shows) return { isKnown: true };
      if (Date.now() - started >= most && (!isBusy || Date.now() - started >= BUSY_WAIT_MS)) throw new StepFailed("that text did not show");
    }
  }

  #said({ isKnown, said, now }: Acted, more = ""): string {
    return [isKnown ? `done${more}` : "not known", said, now === undefined ? "" : `${SHOWS_OTHER_TEXT} ${quoted(now)}`].filter(Boolean).join(", ");
  }

  async run(step: Step, wantedBefore?: boolean): Promise<string> {
    this.#checkTime();
    const screen = this.#screen, how = howOf(step);
    switch (step.do) {
      case "open": return this.#said(await this.#recorded(step, null, async () => {
        const opened = await screen.open(step.url);
        this.hasFreshPage ||= opened.isFresh === true;
        return opened;
      }));
      case "wait": return this.#said(await this.#recorded(step, null, () => this.#wait(step)));
      case "scroll": return this.#said(await this.#recorded(step, null, () => screen.scroll(step.text === "up" ? "up" : "down")));
      case "read": {
        const text = await screen.read(step.near);
        if (text === null) throw new StepFailed("that text is not there");
        if (step.near) await this.#recorded(step, null, async () => ({ isKnown: true }));
        return `= ${text.slice(0, READ_CHARS)}`;
      }
      case "key": {
        const key = step.text ?? step.name;
        if (!key) throw new StepFailed("text is missing: the key");
        this.#seen((await screen.find({}, 0, this.#question)).question);
        return this.#said(await this.#recorded(step, null, () => screen.key(key, how)));
      }
      case "script": return this.#script(step.text ?? "");
      default: return this.#actOnWhatIsThereNow(step, how, wantedBefore);
    }
  }

  async #locateWhenReady(step: Step): Promise<Thing | Place> {
    const at = await this.#locate(step), seen = await this.#screen.scene(true);
    return step.number === undefined && await afterProgress(this.#screen, seen, this.#recorder.lastBefore) !== seen ? this.#locate(step) : at;
  }

  async #actOnWhatIsThereNow(step: Step, how: How, wantedBefore?: boolean): Promise<string> {
    for (let tries = 1; ; tries++) {
      try { return await this.#act(step, await this.#locateWhenReady(step), how, wantedBefore); }
      catch (error) {
        const isRedrawn = error instanceof StepFailed && error.message === WENT_AWAY && step.number === undefined;
        if (!isRedrawn || tries === TRIES) throw error;
      }
    }
  }

  actOn = (step: Step, at: Thing | Place): Promise<string> => { this.#checkTime(); return this.#act(step, at, howOf(step)); };
  takeQuestion(question: string | null): void { this.#question = question; }
  newQuestionIn = (error: unknown): string | null => error instanceof NewQuestion ? error.message : null;

  async #isOn({ number, name, kind }: Thing): Promise<boolean | undefined> {
    if (!TURNS_ON_AND_OFF.test(kind)) return undefined;
    return (await this.#screen.scene()).things.find((one) => one.number === number && one.name === name)?.state.split(" ").includes("on");
  }

  async #act(step: Step, at: Thing | Place, how: How, wantedBefore?: boolean): Promise<string> {
    const screen = this.#screen, thing = isThing(at) ? at : null, text = step.text ?? "";
    if (step.do === "type") {
      const acted = await this.#recorded(step, at, () => screen.type(at, text, how)), isAsAsked = acted.now === undefined || inOneLine(acted.now) === inOneLine(text) || hasPlaceholder(text);
      return isAsAsked ? this.#said({ ...acted, now: undefined }, thing ? `, typed ${quoted(inOneLine(text).slice(0, TYPED_CHARS))}` : "") : this.#said(acted);
    }
    if (step.do === "choose") {
      if (!thing) throw new StepFailed("there is no list at that place");
      return this.#said(await this.#recorded(step, at, () => screen.choose(thing, text, how)));
    }
    const wasOn = thing ? await this.#isOn(thing) : undefined;
    if (wantedBefore !== undefined && wasOn === !wantedBefore) return `it is already ${wasOn ? "on" : "off"}, so it was not pressed`;
    const pressed = thing ? thing.name === step.name ? "" : `, pressed ${thing.name ? quoted(thing.name) : `the thing without a name beside ${quoted(thing.beside)}`}` : `, pressed the place ${at.x},${at.y}`;
    return this.#said(await this.#recorded(step, at, () => screen.press(at, how), wasOn), pressed);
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

interface Outcome { said: string[]; stopped: string; needsPicture: boolean; isError: boolean }
interface ListRun { screen: Screen; listed?: Listed; signal: AbortSignal; budgetMs: number; recorder: Recorder; run(runner: StepRunner): Promise<Outcome> }

export async function runOnScreen({ screen, listed = NOTHING_LISTED, signal, budgetMs, recorder, run }: ListRun): Promise<{ result: ToolResult; listed: Listed; isThrough: boolean }> {
  recorder.begin();
  const first = await screen.scene(), runner = new StepRunner({ screen, signal, deadline: Date.now() + budgetMs, question: first.question, listed, recorder });
  const { said, stopped, needsPicture, isError } = await run(runner);
  const last = await screen.scene().then((scene) => afterProgress(screen, scene, recorder.lastBefore)).catch((error: unknown) => { if (error instanceof StepFailed) return error; throw error; });
  if (last instanceof StepFailed) return { listed, isThrough: false, result: { content: [{ type: "text", text: [stopped, `What is there now could not be looked at: ${last.message}`, recordsText(screen.source, said.join("\n"))].filter(Boolean).join("\n") }], isError: true } };
  recorder.close(last);
  const came = runner.hasFreshPage ? last.lines : onlyNew(last.lines, first.lines), went = last.address === first.address ? onlyNew(first.lines, last.lines) : [];
  const shows = [
    last.question && `Question open now: ${last.question}`,
    `Now at ${last.address} ${quoted(last.title)}`,
    came.length && `Appeared: ${cut(came, NEW_LINES_CHARS).join(" | ")}`,
    went.length && `Went: ${cut(went, GONE_LINES_CHARS).join(" | ")}`,
    `Can be pressed or filled now:\n${cut(last.things.map(thingLine), THINGS_CHARS).join("\n") || "nothing"}${last.leftOut ? `\nand ${last.leftOut} more` : ""}`,
  ].filter(Boolean).join("\n");
  const picture = needsPicture || last.isThin ? await screen.picture() : null;
  const head = [stopped, ...screen.takeNotes()].filter(Boolean).join("\n");
  const text = [head, recordsText(screen.source, [...said, shows].join("\n"))].filter(Boolean).join("\n");
  return {
    listed: listedIn(last), isThrough: !stopped,
    result: { content: [{ type: "text", text }, ...(picture ? [{ type: "image" as const, ...picture }] : [])], ...(isError ? { isError: true } : {}) },
  };
}

export const doSteps = (steps: readonly Step[]) => async (runner: StepRunner): Promise<Outcome> => {
  const said: string[] = [];
  for (const [index, step] of steps.entries()) {
    const label = `${index + 1} ${step.do === "script" ? "script" : labelOf(step)}`, stop = (where: string, hasFailed: boolean): Outcome => {
      const notRun = steps.length - index - (hasFailed ? 1 : 0);
      return { said, stopped: `Stopped ${where}.${notRun > 0 ? ` Not run: the last ${notRun} ${notRun === 1 ? "step" : "steps"}.` : ""}`, needsPicture: hasFailed, isError: hasFailed };
    };
    try { said.push(`${label}: ${await runner.run(step)}`); }
    catch (error) {
      if (runner.newQuestionIn(error) !== null) return stop(QUESTION, false);
      if (!(error instanceof StepFailed)) throw error;
      said.push(`${label}: FAILED, ${error.message}`);
      return stop("at the failed step", true);
    }
  }
  return { said, stopped: "", needsPicture: false, isError: false };
};

export const doJob = (run: (runner: StepRunner) => Promise<JobRun>) => async (runner: StepRunner): Promise<Outcome> => {
  const { stoppedAt, why, said, left, notSeen } = await run(runner);
  if (stoppedAt === null) return { said: [...said, ...(notSeen.length ? [`Not seen this time, but the first time: ${cut(notSeen, GONE_LINES_CHARS).join(" | ")}`] : [])], stopped: "", needsPicture: false, isError: false };
  return { said: [...said, `Stopped at step ${stoppedAt}: ${why}`, ...(left.length ? [`Left of the job: ${left.join("; ")}`] : [])], stopped: `The job stopped at step ${stoppedAt}, and the steps before it are done. The reason stands below: finish the job from here with steps, unless it was refused.`, needsPicture: true, isError: false };
};
