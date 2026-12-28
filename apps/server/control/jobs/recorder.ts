import type { Scene, Thing } from "../../browser/page-things.ts";
import { sanitizeUrl } from "../../browser-tool-shape.ts";
import { namesASecret, redactSecretsInText } from "../../redact.ts";
import type { Step } from "../control-tool.ts";
import type { Drawing, Place } from "../screen.ts";
import { inOneLine, plainName } from "../words.ts";
import { blankOut, blankOutAddress, hasBlank, isOneBlank, isOnlyBlanks, MOST_BLANKS, namesABlank, pageLine, standsIn, withoutNames, withoutNumbers, type Filled } from "./blanks.ts";
import type { SavedStep, Shown, Way } from "./job-store.ts";

interface DoneStep { step: Step; thing: Thing | null; place: Place | null; drawing: Drawing | null; before: Scene; after?: Scene; isKnown: boolean; isSecret: boolean; wasOn?: boolean }
export interface ToLearn { title: string; lists: number; changes: Filled; always: readonly string[]; request: string; otherActAt: number }
export type Learned = Pick<Way, "blanks" | "steps"> & { startedAt: number; startsAt: { address: string; scene: Scene } } | { notSaved: string };

const MOST_SHOWN = 14, MOST_SAVED_STEPS = 100, LONGEST_SHOWN = 200, SHORTEST_CODE = 4;
const LOOKS: ReadonlySet<Step["do"]> = new Set(["wait", "read"]);
const quotedList = (texts: Iterable<string>) => [...new Set(texts)].map((one) => JSON.stringify(one)).join(", ");

export function onlyNew(now: readonly string[], before: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const line of before) left.set(line, (left.get(line) ?? 0) + 1);
  return now.filter((line) => { const count = left.get(line) ?? 0; left.set(line, count - 1); return count <= 0; });
}

export const questionOf = ({ question, things }: Scene, blanks: readonly string[], filled: Filled): string | undefined =>
  question === null ? undefined : pageLine(withoutNames(question, things.map(({ name }) => name)), blanks, filled);

type ReadAfter = NonNullable<SavedStep["readAfter"]>;
const bare = (word: string) => word.replace(/[\p{Sc},]/gu, "");
function standsAfter(lines: readonly string[], text: string): ReadAfter[] {
  if (!/\d/u.test(text) || /\s/u.test(text.trim())) return [];
  const before = lines.map(inOneLine).flatMap((line) => {
    const words = line.split(" "), at = words.findIndex((word) => bare(word) === bare(text.trim()));
    return at > 0 ? [words.slice(0, at).join(" ")] : [];
  });
  return [...new Set(before)].map((words) => ({ words, hasSign: /\p{Sc}/u.test(text), hasCommas: text.includes(",") }));
}

export function valueAfter(lines: readonly string[], { words, hasSign, hasCommas }: ReadAfter): string | null {
  const values = new Set(lines.map(inOneLine).filter((line) => line.startsWith(`${words} `)).map((line) => line.slice(words.length + 1).split(" ")[0]!));
  if (values.size !== 1) return null;
  const [value = ""] = values, signed = hasSign ? value : value.replace(/\p{Sc}/gu, "");
  return hasCommas ? signed : signed.replaceAll(",", "");
}

function withoutReadValues(steps: readonly DoneStep[], out: (text: string) => string): DoneStep[] {
  const kept: DoneStep[] = [];
  for (const done of steps) {
    const last = kept.at(-1);
    if (!LOOKS.has(done.step.do) || !/\d/u.test(out(done.step.text ?? done.step.near ?? ""))) kept.push(done);
    else if (last) kept[kept.length - 1] = { ...last, after: done.after ?? last.after };
  }
  return kept;
}

const KEEPS_BACKUP = /\b(?:backup|recovery) (?:codes?|words?|phrase)\b/iu;
const signOf = ({ step, thing }: DoneStep) => step.do === "key" ? step.text ?? step.name ?? "" : step.do === "press" ? thing?.name ?? "" : "";
function pressesACode(acts: readonly DoneStep[]): boolean {
  let signs = 0;
  return acts.some((done) => (signs = signOf(done).length === 1 ? signs + 1 : 0) >= SHORTEST_CODE);
}
const holdsAKey = (address: string) => redactSecretsInText(address) !== address || /^https?:/iu.test(address) && sanitizeUrl(address).includes("…");

export class Recorder {
  readonly #lists: Array<{ startedAt: number; steps: DoneStep[] }> = [];

  begin(): void { this.#lists.push({ startedAt: Date.now(), steps: [] }); }
  close(scene: Scene): void {
    const last = this.#steps.at(-1);
    if (last && !last.after) last.after = scene;
  }
  get #steps(): DoneStep[] { return this.#lists.flatMap(({ steps }) => steps); }
  get lastBefore(): Scene | undefined { return this.#steps.at(-1)?.before; }
  add(done: DoneStep): void { this.#lists.at(-1)!.steps.push(done); }
  hasPressed(name: string, site: string | undefined): boolean {
    return this.#steps.some(({ step, thing, before }) => step.do === "press" && thing !== null && plainName(thing.name) === plainName(name) && (site === undefined || URL.parse(before.address)?.host === site));
  }

  learn({ title, lists, changes, always, request, otherActAt }: ToLearn): Learned {
    const used = this.#lists.slice(-lists), blanks = Object.keys(changes).filter((name) => changes[name]!.trim());
    const out = (text: string) => blankOut(text, blanks, changes), steps = withoutReadValues(used.flatMap((list) => list.steps), out), acts = steps.filter(({ step }) => !LOOKS.has(step.do));
    if (!acts.length) return { notSaved: "no step was done here for this request" };
    if (otherActAt > (this.#lists.at(-lists - 1)?.startedAt ?? 0)) return { notSaved: "a part of it was done with another tool, and a saved job can only do the steps of this one" };
    if (steps.length > MOST_SAVED_STEPS) return { notSaved: `it has more than ${MOST_SAVED_STEPS} steps` };
    if (acts.some(({ thing, place, drawing }) => (place || thing?.name === "") && !drawing)) return { notSaved: "a step pressed a place in a picture of a page, and that can't be found again" };
    if (acts.some(({ step }) => step.dialog)) return { notSaved: "a step answered a box of the page with OK, and a later time can't check beforehand what such a box asks" };
    if (steps.some(({ step, before }, at) => [step.url ?? "", at === 0 && step.do !== "open" ? before.address : ""].some(holdsAKey))) return { notSaved: "an address in it holds a key or a code" };
    if (pressesACode(acts)) return { notSaved: "a code was put in sign by sign, and a code is never saved" };
    if (blanks.length > MOST_BLANKS) return { notSaved: `it has more than ${MOST_BLANKS} things that change` };
    const twins = blanks.filter((name) => blanks.some((other) => other !== name && plainName(changes[other]!) === plainName(changes[name]!)));
    if (twins.length) return { notSaved: `${quotedList(twins)} were the same this time, so nobody can tell which step used which` };
    const unnamed = new Set(acts.flatMap(({ step, thing }) => [step.do === "press" ? thing?.name ?? "" : "", step.near ?? ""]).filter((text) =>
      standsIn(request, text) && !namesABlank(out(text), blanks, changes) && ![title, ...always].some((one) => standsIn(one, text))));
    if (unnamed.size) return { notSaved: `the request says ${quotedList(unnamed)} and a step uses it. Give learn again, alone: what was picked for this request goes in changes with a name for it, such as {"account": ${JSON.stringify([...unnamed][0])}}; what is pressed every time goes in always` };
    const readFrom = ({ step, before }: DoneStep) => step.do === "type" && step.text && !isOnlyBlanks(out(step.text)) && !standsIn(request, step.text) ? standsAfter(before.lines, step.text) : [];
    const fieldsOf = (some: readonly DoneStep[]) => quotedList(some.map(({ step, thing }) => thing?.name || step.near || "a field without a name"));
    const untold = steps.filter((done) => ["type", "choose"].includes(done.step.do) && done.step.text && !isOnlyBlanks(out(done.step.text)) && !readFrom(done).length);
    if (untold.length) return { notSaved: `it does not say what was typed or chosen in ${fieldsOf(untold)}. Give learn again, alone, with a name of your own in changes for each of these texts` };
    const passwords = steps.filter(({ isSecret, step }) => isSecret && step.text && !isOneBlank(out(step.text)));
    if (passwords.length) return { notSaved: `a password was typed in ${fieldsOf(passwords)}, and a password is never saved. Give learn again, alone, with the whole of it in changes` };
    const unclear = steps.filter((done) => readFrom(done).length > 1);
    if (unclear.length) return { notSaved: `what was typed in ${fieldsOf(unclear)} stood in more than one place, so nobody can tell where to read it the next time` };
    const readFresh = [...steps.flatMap((done) => readFrom(done).length ? [bare(done.step.text!.trim())] : []), ...used.flatMap((list) => list.steps).flatMap(({ step }) => step.do === "read" && step.near ? [bare(step.near)] : [])];
    const saved = steps.map((done): SavedStep => {
      const { step, thing, place, drawing, before, after = before } = done, isAct = !LOOKS.has(step.do), kept: SavedStep = { do: step.do as SavedStep["do"], shown: [] };
      if (isAct && step.do !== "type") {
        kept.shown = this.#shown(before, after, (line) => readFresh.some((value) => standsIn(bare(line), value)) ? withoutNumbers(pageLine(line, blanks, changes)) : pageLine(line, blanks, changes));
        const question = questionOf(after, blanks, changes);
        if (question !== undefined) kept.question = question;
      }
      if (thing?.name) { kept.name = out(thing.name); kept.kind = thing.kind; if (step.near || thing.twins) kept.near = out(step.near ?? thing.beside); }
      else if ((thing || place) && drawing) { const { x, y } = (thing ?? place)!, { rightOf, leftOf, ...spot } = drawing.spot; kept.look = { ...drawing, spot: { ...spot, ...(rightOf ? { rightOf: out(rightOf) } : {}), ...(leftOf ? { leftOf: out(leftOf) } : {}) }, beside: out(thing?.beside ?? ""), x, y }; if (thing) kept.kind = thing.kind; }
      else if (step.near) kept.near = out(step.near);
      if (step.url !== undefined) kept.url = blankOutAddress(step.url, blanks, changes);
      if (step.seconds !== undefined) kept.seconds = step.seconds;
      if (step.headed) kept.headed = true;
      if (done.isSecret) kept.isSecret = true;
      if (done.wasOn !== undefined) kept.wasOn = done.wasOn;
      if (step.do === "key" || step.do === "scroll" || step.do === "wait") kept.text = step.do === "wait" ? out(step.text ?? "") : step.text ?? step.name ?? "";
      if (step.do === "type" || step.do === "choose") {
        const [from] = readFrom(done);
        if (from) kept.readAfter = { ...from, words: out(from.words) };
        else kept.text = out(step.text ?? "");
      }
      return kept;
    });
    const startsAt = blankOutAddress(steps[0]!.before.address, blanks, changes), inWhole = JSON.stringify([saved, startsAt]), unused = blanks.filter((_, at) => !inWhole.includes(blankOut(changes[blanks[at]!]!, blanks, changes)));
    if (unused.length) return { notSaved: `nothing in these steps has to do with ${quotedList(unused)} from changes. Give learn again, alone: with more lists when it was done in a list before, or without it in changes` };
    const blind = steps.filter(({ isKnown }, at) => !isKnown && !saved[at]!.shown.length && saved[at]!.question === undefined && !LOOKS.has(steps[at + 1]?.step.do ?? "open"));
    if (blind.length) return { notSaved: `nothing changed after ${quotedList(blind.map((done) => done.thing?.name || signOf(done) || done.step.do))}, so a later time could not tell whether it worked. When the job comes up again, put a wait for the text that shows it worked right behind it, and give learn then` };
    const [{ step: first, before, after = before }] = steps as [DoneStep, ...DoneStep[]];
    return { blanks, steps: saved, startedAt: used.find((list) => list.steps.length)!.startedAt, startsAt: { address: startsAt, scene: first.do === "open" ? after : before } };
  }

  #shown(before: Scene, after: Scene, inWords: (line: string) => string): Shown[] {
    const names = (scene: Scene) => scene.things.map(({ name }) => name).filter(Boolean), buttons = new Set(names(after).map(inOneLine));
    const gone = onlyNew(before.lines, after.lines).map((line) => withoutNumbers(inWords(line))), kept = new Map<string, Shown>();
    for (const line of [...onlyNew(after.lines, before.lines), ...onlyNew(names(after), names(before))].map(inOneLine)) {
      const text = inWords(line);
      if (!text || text.length > LONGEST_SHOWN || redactSecretsInText(line) !== line || namesASecret(line) || KEEPS_BACKUP.test(line)) continue;
      if (!hasBlank(text) || isOnlyBlanks(text)) { kept.set(text, { text }); continue; }
      if (buttons.has(line)) continue;
      const words = withoutNumbers(text).split(" "), was = gone.find((other) => other.split(" ").filter((word) => words.includes(word)).length * 2 >= words.length);
      kept.set(text, was ? { text, words: words.filter((word) => !was.split(" ").includes(word)) } : { text });
    }
    const all = [...kept.values()], told = all.filter(({ text }) => hasBlank(text));
    return [...told, ...all.filter((one) => !told.includes(one))].slice(0, Math.max(MOST_SHOWN, told.length));
  }
}
