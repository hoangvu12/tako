import type { LocaleKey } from "@/locales";
import { t } from "./i18n";

type Verb = readonly [running: LocaleKey, done: LocaleKey];
export type Input = Record<string, unknown> | null;
type Step = readonly [Verb, target: (input: Input) => string | undefined];

const LOOK: Verb = ["advanced.verb.look.running", "advanced.verb.look.done"];
const CLICK: Verb = ["advanced.verb.click.running", "advanced.verb.click.done"];
const TYPE: Verb = ["advanced.verb.type.running", "advanced.verb.type.done"];
const TYPE_INTO: Verb = ["advanced.verb.typeInto.running", "advanced.verb.typeInto.done"];
const SCROLL: Verb = ["advanced.verb.scroll.running", "advanced.verb.scroll.done"];
const CHOOSE: Verb = ["advanced.verb.choose.running", "advanced.verb.choose.done"];
const PRESS: Verb = ["advanced.verb.press.running", "advanced.verb.press.done"];
const WAIT: Verb = ["advanced.verb.wait.running", "advanced.verb.wait.done"];
const OPEN: Verb = ["advanced.verb.fetch.running", "advanced.verb.fetch.done"];
const SCRIPT: Verb = ["advanced.verb.computerScript.running", "advanced.verb.computerScript.done"];

const text = (input: Input, key: string) => {
  const value = input?.[key];
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim() : undefined;
};
const app = (input: Input) => text(input, "app")?.replace(/\.exe$/i, "");
const appOrScreen = (input: Input) => app(input) ?? t("advanced.target.screen");
const nothing = () => undefined;
const each = (commands: readonly string[], step: Step): Record<string, Step> => Object.fromEntries(commands.map((command) => [command, step]));

const COMMANDS: Record<string, Step> = {
  screenshot: [["advanced.verb.screenshot.running", "advanced.verb.screenshot.done"], appOrScreen],
  wait: [WAIT, (input) => text(input, "text") ?? text(input, "window") ?? appOrScreen(input)],
  "skills get": [["advanced.verb.guide.running", "advanced.verb.guide.done"], nothing],
  ...each(["snapshot", "find", "get", "is", "list-windows", "list-apps", "list-displays", "list-surfaces", "list-notifications", "status"], [LOOK, appOrScreen]),
  ...each(["click", "double-click", "triple-click", "right-click", "mouse-click", "toggle", "check", "uncheck", "expand", "collapse"], [CLICK, nothing]),
  select: [CLICK, (input) => text(input, "value")],
  type: [TYPE, (input) => text(input, "text")],
  "set-value": [TYPE, (input) => text(input, "value")],
  press: [PRESS, (input) => text(input, "combo")],
  ...each(["scroll", "scroll-to", "mouse-wheel"], [SCROLL, nothing]),
  launch: [OPEN, app],
  "close-app": [["advanced.verb.close.running", "advanced.verb.close.done"], app],
};

const LISTED_STEPS: Record<string, Step> = {
  open: [OPEN, (step) => placeOf(text(step, "url") ?? text(step, "name"))],
  press: [CLICK, (step) => text(step, "name")],
  type: [TYPE_INTO, (step) => text(step, "name")],
  choose: [CHOOSE, (step) => text(step, "text")],
  key: [PRESS, (step) => text(step, "text") ?? text(step, "name")],
  scroll: [SCROLL, nothing],
  wait: [WAIT, (step) => text(step, "text")],
  read: [LOOK, (step) => text(step, "near") ?? t("advanced.target.page")],
  script: [SCRIPT, nothing],
};
const IS_AN_ACT: ReadonlySet<Verb> = new Set([OPEN, CLICK, TYPE_INTO, CHOOSE, PRESS]);
const HISTORY: ReadonlySet<string | undefined> = new Set(["back", "forward", "reload"]);

const placeOf = (address: string | undefined) => HISTORY.has(address) ? t("advanced.target.page") : address?.replace(/^https?:\/\//, "").replace(/\/$/, "");

interface ComputerStep { verb: Verb; target?: string; typed?: boolean }

function stepIn(steps: Record<string, Step>, name: string | undefined, input: Input): ComputerStep | undefined {
  if (!name || !Object.hasOwn(steps, name)) return undefined;
  const [verb, target] = steps[name]!;
  return { verb, target: target(input), typed: verb === TYPE };
}

export const isControlTool = (bare: string): boolean => /^(?:(?:browser|computer)_{1,2})?control$/.test(bare);

export type ControlWork = "job" | "learn" | "website" | "program";
export function controlWork(input: Input): ControlWork {
  if (input?.job) return "job";
  if (input?.learn && !input.steps) return "learn";
  return input && !text(input, "window") ? "website" : "program";
}

export function controlKind(input: Input): "job" | "look" | "browser" | "program" {
  const work = controlWork(input);
  if (work === "job" || work === "learn") return "job";
  const steps = Array.isArray(input?.steps) ? input.steps as Input[] : [];
  if (steps.length && steps.every((step) => step?.do === "read" || step?.do === "wait")) return "look";
  return work === "website" ? "browser" : "program";
}

const wordsOfId = (id: string | undefined) => {
  const words = id?.replace(/(?:^|-)[0-9a-f]{8}$/, "").replaceAll("-", " ");
  return words ? words[0]!.toUpperCase() + words.slice(1) : undefined;
};

const QUOTED = String.raw`"(?:[^"\\\p{Cc}]|\\(?:["\\/bfnrt]|u[\da-f]{4}))*`;
const TEXT_BLOCK = new RegExp(`"text": (${QUOTED})`, "gu"), JOB_NAME = new RegExp(`^Job: (${QUOTED}")$`, "mu"), TYPED = new RegExp(`: done, typed (${QUOTED}")`, "u");

function saidIn(output = ""): string {
  const blocks = /^\s*[[{]/.test(output) ? [...output.matchAll(TEXT_BLOCK)] : [];
  return blocks.length ? blocks.map(([, said]) => JSON.parse(`${said}"`) as string).join("\n") : output;
}

function wordsAfter(sign: RegExp, said: string): string | undefined {
  const words = sign.exec(said)?.[1];
  return words && JSON.parse(words) as string;
}

function controlStep(input: Input, output?: string): ComputerStep | undefined {
  const said = saidIn(output);
  if (input?.job) return { verb: ["advanced.verb.knownJob.running", "advanced.verb.knownJob.done"], target: wordsAfter(JOB_NAME, said) ?? wordsOfId(text(input.job as Input, "name")) };
  if (!Array.isArray(input?.steps)) {
    const isSaved = said.startsWith("Saved as the job");
    return input?.learn ? { verb: ["advanced.verb.learnJob.running", isSaved ? "advanced.verb.learnJob.done" : "advanced.verb.learnJob.notSaved"], target: text(input.learn as Input, "title") } : undefined;
  }
  const window = text(input, "window");
  const steps = (input.steps as Input[]).map((step) => stepIn(LISTED_STEPS, text(step, "do"), step));
  const [first] = steps;
  if (first && steps.length === 1) {
    if (first.verb === OPEN) return { ...first, target: first.target ?? window };
    const typed = first.verb === TYPE_INTO ? wordsAfter(TYPED, said) : undefined;
    return typed ? { verb: TYPE, target: typed, typed: true } : first.verb === TYPE_INTO && !first.target ? { verb: TYPE } : first;
  }
  const notRun = Number(/^Stopped .* Not run: the last (\d+) steps?\.$/m.exec(said)?.[1] ?? 0);
  const acts = steps.slice(0, steps.length - notRun).flatMap((step) => step?.target && IS_AN_ACT.has(step.verb) ? step.target : []);
  return window ? { verb: ["advanced.verb.use.running", "advanced.verb.use.done"], target: [window, ...acts].join(" · ") }
    : { verb: ["advanced.verb.browser.running", "advanced.verb.browser.done"], target: acts.join(" · ") || undefined };
}

export function computerStep(tool: string, input: Input, output?: string): ComputerStep | undefined {
  if (tool === "run_script") return { verb: SCRIPT };
  if (isControlTool(tool)) return controlStep(input, output);
  if (tool !== "desktop_observe" && tool !== "desktop_act") return undefined;
  return stepIn(COMMANDS, text(input, "command"), input);
}
