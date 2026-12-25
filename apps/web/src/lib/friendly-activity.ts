import type { LocaleKey } from "@/locales";
import type { Message } from "@/state/store";
import type { LiveStatus } from "@/state/turn-status";
import { t, tOptional } from "./i18n";
import { appLabel, appToolCall } from "./app-tools";
import { phraseCycle, turnNowPhrases, type LiveActivityPhrases } from "./live-activity";
import { tokenApp } from "../../../../packages/shared/app-tokens";
import { stepPhrases } from "./live-step-words";

const NORMAL: LocaleKey[] = [
  "chat.friendly.word.thinking", "chat.friendly.word.working", "chat.friendly.word.onIt", "chat.friendly.word.gettingItDone",
  "chat.friendly.word.figuringItOut", "chat.friendly.word.almostThere",
];

const FUN: LocaleKey[] = [
  "chat.friendly.fun.pondering", "chat.friendly.fun.mulling", "chat.friendly.fun.noodling", "chat.friendly.fun.percolating",
  "chat.friendly.fun.simmering", "chat.friendly.fun.marinating", "chat.friendly.fun.brewing", "chat.friendly.fun.cooking",
  "chat.friendly.fun.tinkering", "chat.friendly.fun.crafting", "chat.friendly.fun.conjuring", "chat.friendly.fun.hatching",
  "chat.friendly.fun.whippingUp", "chat.friendly.fun.wrangling", "chat.friendly.fun.rummaging", "chat.friendly.fun.whirring",
  "chat.friendly.fun.cogitating", "chat.friendly.fun.synthesizing", "chat.friendly.fun.triangulating", "chat.friendly.fun.calibrating",
  "chat.friendly.fun.combobulating", "chat.friendly.fun.discombobulating", "chat.friendly.fun.shenaniganing",
  "chat.friendly.fun.bamboozling", "chat.friendly.fun.doodling", "chat.friendly.fun.stargazing", "chat.friendly.fun.sleuthing",
  "chat.friendly.fun.scheming",
];

type Pool = { words: LocaleKey[]; legacy: LocaleKey[] };

const DIGGING: LocaleKey[] = ["chat.friendly.digging"];
const CLICKING: LocaleKey[] = ["chat.friendly.clicking"];
const CODE: LocaleKey[] = ["chat.friendly.code"];

export const WORD_POOLS = {
  thinking: { words: NORMAL, legacy: ["chat.friendly.thinking", "chat.friendly.mulling", "chat.friendly.puttingTogether"] },
  generic: { words: NORMAL, legacy: ["chat.friendly.working", "chat.friendly.chipping", "chat.friendly.gettingDone", "chat.friendly.progress", "chat.friendly.handling"] },
  typing: { words: ["chat.friendly.word.writing", "chat.friendly.word.wrappingUp"], legacy: ["chat.typing"] },
  web: { words: ["chat.friendly.word.searching"], legacy: DIGGING },
  page: { words: ["chat.friendly.word.reading"], legacy: DIGGING },
  openPage: { words: ["chat.friendly.word.openingAPage"], legacy: CLICKING },
  browsing: { words: ["chat.friendly.word.browsing"], legacy: CLICKING },
  clicking: { words: ["chat.friendly.word.clicking"], legacy: CLICKING },
  form: { words: ["chat.friendly.word.fillingAForm"], legacy: CLICKING },
  typingInto: { words: ["chat.friendly.word.typing"], legacy: CLICKING },
  screen: { words: ["chat.friendly.word.lookingAtTheScreen"], legacy: CLICKING },
  computer: { words: ["chat.friendly.word.usingTheComputer"], legacy: CLICKING },
  files: { words: ["chat.friendly.word.checkingFiles"], legacy: DIGGING },
  editing: { words: ["chat.friendly.word.editingFiles"], legacy: CODE },
  saving: { words: ["chat.friendly.word.saving"], legacy: CODE },
  code: { words: ["chat.friendly.word.writingCode"], legacy: CODE },
  commands: { words: ["chat.friendly.word.runningACommand"], legacy: ["chat.friendly.commands"] },
  memory: { words: ["chat.friendly.word.remembering"], legacy: DIGGING },
  team: { words: ["chat.friendly.word.askingATeammate"], legacy: ["chat.friendly.team"] },
  publish: { words: [], legacy: ["chat.activity.publishPage"] },
} satisfies Record<string, Pool>;

export type PoolName = keyof typeof WORD_POOLS;

export function poolWords(name: PoolName): string[] {
  const pool: Pool = WORD_POOLS[name];
  const words = pool.words.flatMap((key) => tOptional(key) ?? []);
  return [...new Set(words.length > 0 ? words : pool.legacy.map((key) => t(key)))];
}

export function funWords(): string[] {
  return FUN.flatMap((key) => tOptional(key) ?? []);
}

export function plainWord(kind: "thinking" | "working"): string {
  return tOptional(kind === "thinking" ? "chat.friendly.word.thinking" : "chat.friendly.word.working") ?? poolWords(kind === "thinking" ? "thinking" : "generic")[0]!;
}

export const FUN_AFTER_MS = 15_000;
export const FUN_FULL_MS = 60_000;

export function funChance(elapsedMs: number): number {
  if (elapsedMs < FUN_AFTER_MS) return 0;
  return 0.25 + 0.25 * Math.min(1, (elapsedMs - FUN_AFTER_MS) / (FUN_FULL_MS - FUN_AFTER_MS));
}

function unit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

export function workingWord(normal: readonly string[], fun: readonly string[], seed: string, step: number, elapsedMs: number, previous?: string | null): string {
  if (step <= 0 || normal.length === 0) return normal[0] ?? "";
  const playful = fun.length > 0 && unit(`${seed}|fun|${step}`) < funChance(elapsedMs);
  const pool = playful ? fun : normal;
  const bag = `${seed}|${playful ? "fun" : "normal"}`;
  const word = phraseCycle(pool, bag, step);
  return word === previous ? phraseCycle(pool, bag, step + 1) : word;
}

const STEP_POOLS: Record<string, PoolName> = { command: "commands", web: "web", fetch: "page" };

const BY_PHASE: Array<[readonly string[], PoolName]> = [
  [["chat.activity.reply"], "typing"],
  [["chat.activity.searchWeb"], "web"],
  [["chat.activity.readPage"], "page"],
  [["chat.activity.readFile", "chat.activity.searching"], "files"],
  [["chat.activity.writeFile"], "saving"],
  [["chat.activity.editFile"], "editing"],
  [["chat.activity.runCommand"], "commands"],
  [["chat.activity.screen"], "screen"],
  [["chat.activity.computer"], "computer"],
  [["chat.activity.openPage"], "openPage"],
  [["chat.activity.handoff", "chat.activity.askTeammate", "chat.activity.messagePerson", "chat.activity.whosAround"], "team"],
  [["chat.activity.publishPage"], "publish"],
];

const named = (...words: string[]) => new RegExp(`(?:^|[_\\W])(?:${words.join("|")})(?:$|[_\\W])`, "i");
const BY_TOOL: Array<[RegExp, PoolName]> = [
  [named("remember", "recall", "memory", "memories"), "memory"],
  [named("fill", "form", "select_option"), "form"],
  [named("type", "keypress", "press_key"), "typingInto"],
  [named("click", "hover", "drag"), "clicking"],
  [named("navigate", "open_url", "goto"), "openPage"],
  [named("screenshot", "screen_capture"), "screen"],
  [named("scroll", "browse", "browser"), "browsing"],
];

const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|sh|sql|vue|svelte|css|scss|html?)$/i;

const OWN_SERVERS = new Set(["tako", "agents", "tako", "computer", "browser", "harness"]);

export function toolService(name: string | undefined, input?: string): string | null {
  const inApp = appToolCall(name ?? "", input);
  if (inApp) return inApp.app ? appLabel(inApp.app) : null;
  const server = /^mcp__([^_]+(?:-[^_]+)*)__(.+)$/.exec(name ?? "");
  if (!server) return null;
  const id = server[1];
  if (OWN_SERVERS.has(id!.toLowerCase())) return null;
  return tokenApp(id!.toLowerCase())?.label ?? id!.charAt(0).toUpperCase() + id!.slice(1).toLowerCase();
}

export const TYPING_PHASE = "friendly:chat.typing";

export function startsAnywhere(phase: string): boolean {
  return phase === "friendly:generic" || phase === "friendly:thinking";
}

function phrases(name: PoolName): LiveActivityPhrases {
  const said: LiveActivityPhrases = { phase: name === "typing" ? TYPING_PHASE : `friendly:${name}`, phrases: poolWords(name) };
  return name === "generic" || name === "thinking" ? { ...said, fun: funWords() } : said;
}

function toolPool(name: string | undefined): PoolName | null {
  const tool = (name ?? "").replace(/^mcp__[^_]+(?:-[^_]+)*__/, "");
  return tool ? BY_TOOL.find(([pattern]) => pattern.test(tool))?.[1] ?? null : null;
}

export function friendlyNowPhrases(status: LiveStatus | null, message?: Message, calls?: readonly Message[]): LiveActivityPhrases {
  const plain = message?.kind === "activity" && message.tool?.spoken ? { ...message, tool: { ...message.tool, spoken: undefined } } : message;
  const now = turnNowPhrases(status, plain);
  if (now?.phase.startsWith("notice:") || now?.phase.startsWith("toolStep.")) return now;
  const specific = calls ? stepPhrases(status, message, calls) : null;
  if (specific) return specific;
  if (now?.phase.startsWith("step:")) {
    const name = STEP_POOLS[now.phase.split(":")[1] ?? ""];
    return name ? phrases(name) : now;
  }
  const tool = (status && "tool" in status ? status.tool : undefined) ?? (message?.kind === "activity" && message.tool?.ok === undefined ? message.tool?.name : undefined);
  const byTool = toolPool(tool);
  if (byTool) return phrases(byTool);
  const service = toolService(tool, message?.kind === "activity" && message.tool?.name === tool ? message.tool?.input : undefined);
  if (service) return { phase: `friendly:service:${service}`, phrases: [t("chat.friendly.service", { service })] };
  if (!now) return phrases("generic");
  if (now.phase === "chat.activity.thinking") return phrases("thinking");
  if (now.phase.startsWith("live:read:")) return phrases("files");
  if (now.phase.startsWith("live:")) {
    const file = status && "file" in status ? status.file ?? status.target : undefined;
    if (status?.activity === "edit") return phrases("editing");
    return phrases(file && CODE_FILE.test(file) ? "code" : "saving");
  }
  const match = BY_PHASE.find(([phases]) => phases.includes(now.phase));
  return phrases(match ? match[1] : "generic");
}
