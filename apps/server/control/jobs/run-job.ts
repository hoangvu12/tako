import { HIDDEN_VALUE, type Scene, type Thing } from "../../browser/page-things.ts";
import type { Step } from "../control-tool.ts";
import { StepFailed, type Place, type Screen } from "../screen.ts";
import { SHOWS_OTHER_TEXT, type StepRunner } from "../step-list.ts";
import { inOneLine } from "../words.ts";
import { fillIn, fillInAddress, hasBlank, pageLine, withoutNumbers, type Filled } from "./blanks.ts";
import type { SavedStep, Shown, Way } from "./job-store.ts";
import { questionOf, valueAfter } from "./recorder.ts";

const CHECK_MS = 2_500, BUSY_CHECK_MS = 9_000, POLL_MS = 30;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const quoted = (text: string) => JSON.stringify(text);

export interface JobRun { stoppedAt: number | null; why: string; said: string[]; left: string[]; notSeen: string[]; steps: SavedStep[] }

export const stepInWords = ({ do: act, name, look, near, readAfter, text, url }: SavedStep, put: (text: string) => string, putAddress = put): string => [
  act, name !== undefined && quoted(put(name)), look && `the thing without a name${look.beside && ` ${put(look.beside)}`}`, near !== undefined && `near ${quoted(put(near))}`,
  readAfter ? `what stands after ${quoted(put(readAfter.words))}` : text !== undefined && quoted(put(text)), url !== undefined && putAddress(url),
].filter(Boolean).join(" ");

export async function runJob({ way: { blanks, steps }, fill, hasGoneThrough, screen, runner }: { way: Pick<Way, "blanks" | "steps">; fill: Filled; hasGoneThrough: boolean; screen: Screen; runner: StepRunner }): Promise<JobRun> {
  const put = (text: string) => fillIn(text, blanks, fill), said: string[] = [], notSeen: string[] = [], seen: SavedStep[] = [];
  const real = (step: SavedStep): Step => ({
    do: step.do, ...(step.name !== undefined ? { name: put(step.name) } : {}), ...(step.kind && step.name ? { kind: step.kind } : {}), ...(step.near !== undefined ? { near: put(step.near) } : {}),
    ...(step.text !== undefined ? { text: put(step.text) } : {}), ...(step.url !== undefined ? { url: fillInAddress(step.url, blanks, fill) } : {}),
    ...(step.seconds ? { seconds: step.seconds } : {}), ...(step.headed ? { headed: step.headed } : {}),
  });
  const inWords = (step: SavedStep) => stepInWords(step.isSecret ? { ...step, text: undefined } : step, put, (url) => fillInAddress(url, blanks, fill));

  function compare(scene: Scene, shown: readonly Shown[]): { missing: Shown[]; seen: Shown[] } {
    const now = [...scene.lines, ...scene.things.map(({ name }) => name)], blanked = now.map((line) => pageLine(line, blanks, fill)), counted = blanked.map(withoutNumbers);
    const asIs = new Set([...now.map(inOneLine), ...now.map(withoutNumbers)]), there = new Set([...blanked, ...counted]), missing: Shown[] = [], seen: Shown[] = [];
    for (const one of shown) {
      const { text, words } = one, has = (wanted: string) => there.has(wanted) || (!hasBlank(wanted) && asIs.has(wanted)), otherNumbers = withoutNumbers(text);
      if (has(text) || (words !== undefined && counted.some((line) => hasBlank(line) && words.every((word) => line.split(" ").includes(word))))) seen.push(one);
      else if (!hasGoneThrough && has(otherNumbers)) seen.push({ ...one, text: otherNumbers });
      else missing.push(one);
    }
    return { missing, seen };
  }

  async function checked(step: SavedStep): Promise<void> {
    for (const began = Date.now(); ; await pause(POLL_MS)) {
      const scene = await screen.scene(), { missing, seen: shown } = compare(scene, step.shown), asked = questionOf(scene, blanks, fill), spent = Date.now() - began;
      const isOther = asked !== undefined && asked !== step.question, mayStillFill = step.question !== undefined && spent < CHECK_MS;
      if (isOther && !mayStillFill) throw new StepFailed(`a question is open that did not come last time: ${scene.question}`);
      if (!missing.length && asked === step.question) { runner.takeQuestion(scene.question); seen.push({ ...step, shown }); return; }
      if (spent < CHECK_MS || (spent < BUSY_CHECK_MS && (await screen.shows("", 0)).isBusy)) continue;
      if (asked !== step.question) throw new StepFailed("the question that came last time did not come");
      if (hasGoneThrough || missing.length === step.shown.length || missing.some(({ text }) => hasBlank(text))) throw new StepFailed(`after it ${missing.slice(0, 3).map(({ text }) => quoted(put(text))).join(", ")} should show and does not`);
      notSeen.push(...missing.map(({ text }) => put(text)));
      seen.push({ ...step, shown });
      runner.takeQuestion(scene.question);
      return;
    }
  }

  async function nameless(step: SavedStep, { drawn, isOnly, beside, x, y }: NonNullable<SavedStep["look"]>): Promise<Thing | Place> {
    for (const began = Date.now(); ; await pause(POLL_MS)) {
      const alike = (await screen.alike(drawn, { x, y })).filter((one) => ("number" in one) === (step.kind !== undefined)), besideIt = alike.filter((one) => "number" in one && one.beside === put(beside));
      const canBeAnywhere = drawn !== "" && ((isOnly && !hasBlank(beside)) || step.kind === undefined);
      const found = canBeAnywhere && alike.length === 1 ? alike[0] : besideIt.length === 1 ? besideIt[0] : undefined;
      if (found) return found;
      if (Date.now() - began >= CHECK_MS) throw new StepFailed(alike.length ? "several things look like the thing without a name" : "nothing there looks like the thing without a name");
    }
  }

  async function freshValue({ words, ...form }: NonNullable<SavedStep["readAfter"]>): Promise<string> {
    const value = valueAfter((await screen.scene()).lines, { ...form, words: put(words) });
    if (value === null) throw new StepFailed(`no single value stands after ${quoted(put(words))}`);
    return value;
  }

  async function run(step: SavedStep): Promise<string> {
    const now = { ...real(step), ...(step.readAfter ? { text: await freshValue(step.readAfter) } : {}) };
    return step.look ? runner.actOn(now, await nameless(step, step.look)) : runner.run(now, step.wasOn);
  }

  for (const [at, step] of steps.entries()) {
    let isDone = false;
    try {
      const answer = await run(step);
      isDone = true;
      said.push(`${at + 1} ${inWords(step.do === "type" ? { ...step, text: undefined } : step)}: ${answer}`);
      if (step.do === "type" && answer.includes(SHOWS_OTHER_TEXT) && !answer.endsWith(quoted(HIDDEN_VALUE))) throw new StepFailed("the field does not show what was typed");
      if (step.do === "type" || step.do === "wait" || step.do === "read") seen.push(step);
      else await checked(step);
    } catch (error) {
      const question = runner.newQuestionIn(error);
      if (question === null && !(error instanceof StepFailed)) throw error;
      const why = question === null ? (error as StepFailed).message : `a question is open that did not come last time: ${question}`;
      return { stoppedAt: at + 1, why, said, left: steps.slice(isDone ? at + 1 : at).map(inWords), notSeen, steps: seen };
    }
  }
  return { stoppedAt: null, why: "", said, left: [], notSeen, steps: seen };
}
