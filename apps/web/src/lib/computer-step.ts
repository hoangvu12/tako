import type { LocaleKey } from "@/locales";
import { t } from "./i18n";

type Verb = readonly [running: LocaleKey, done: LocaleKey];
type Input = Record<string, unknown> | null;
type Step = readonly [Verb, target: (input: Input) => string | undefined];

const LOOK: Verb = ["advanced.verb.look.running", "advanced.verb.look.done"];
const CLICK: Verb = ["advanced.verb.click.running", "advanced.verb.click.done"];
const TYPE: Verb = ["advanced.verb.type.running", "advanced.verb.type.done"];
const SCROLL: Verb = ["advanced.verb.scroll.running", "advanced.verb.scroll.done"];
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
  wait: [["advanced.verb.wait.running", "advanced.verb.wait.done"], (input) => text(input, "text") ?? text(input, "window") ?? appOrScreen(input)],
  "skills get": [["advanced.verb.guide.running", "advanced.verb.guide.done"], nothing],
  ...each(["snapshot", "find", "get", "is", "list-windows", "list-apps", "list-displays", "list-surfaces", "list-notifications", "status"], [LOOK, appOrScreen]),
  ...each(["click", "double-click", "triple-click", "right-click", "mouse-click", "toggle", "check", "uncheck", "expand", "collapse"], [CLICK, nothing]),
  select: [CLICK, (input) => text(input, "value")],
  type: [TYPE, (input) => text(input, "text")],
  "set-value": [TYPE, (input) => text(input, "value")],
  press: [["advanced.verb.press.running", "advanced.verb.press.done"], (input) => text(input, "combo")],
  ...each(["scroll", "scroll-to", "mouse-wheel"], [SCROLL, nothing]),
  launch: [["advanced.verb.fetch.running", "advanced.verb.fetch.done"], app],
  "close-app": [["advanced.verb.close.running", "advanced.verb.close.done"], app],
};

/** What one call on a computer did; undefined for any other tool, and for a command with no words of its own. */
export function computerStep(tool: string, input: Input): { verb: Verb; target?: string; typed?: boolean } | undefined {
  if (tool === "run_script") return { verb: SCRIPT };
  if (tool !== "desktop_observe" && tool !== "desktop_act") return undefined;
  const [verb, target] = COMMANDS[text(input, "command") ?? ""] ?? [];
  return verb && { verb, target: target!(input), typed: verb === TYPE };
}
