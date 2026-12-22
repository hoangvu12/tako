import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { z } from "zod";

import { NOT_CHECKED, SET_UP_AGAIN, STOPS_WORKING, type DeviceMovePlan, type StaysBehind, type StaysBehindKind } from "../../../packages/shared/device-move.ts";
import type { MessengerPlatform } from "../../../packages/shared/messengers.ts";
import { browserProfileDirectory } from "../browser-engine.ts";
import { readAccountChoices } from "../connector-account-choice.ts";
import type { HeldTurn } from "../host/limit-hold.ts";
import { folderElsewhere } from "./chats.ts";
import { foldersOf, notCopied } from "./whole-folder.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord, GroupRecord } from "../store.ts";
import type { WaitRecord } from "../waits.ts";

const OWN_MACHINE = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

export function waitTravels(wait: Pick<WaitRecord, "condition">, livesThere: (botId: string) => boolean): boolean {
  const { condition } = wait;
  switch (condition.kind) {
    case "time": return true;
    case "url_contains":
    case "url_missing": return !OWN_MACHINE.has(new URL(condition.url).hostname);
    case "bot_idle": return livesThere(condition.botId);
    default: return false;
  }
}

const SHOWN_IN_ORDER: readonly StaysBehindKind[] = [...STOPS_WORKING, ...SET_UP_AGAIN, ...NOT_CHECKED];
interface Named { name: string }
export interface StaysBehindDeps {
  waits(): readonly WaitRecord[];
  waitTravels(wait: WaitRecord, deviceId: string): boolean;
  webhooks(botId: string): readonly Named[];
  groups(): readonly Pick<GroupRecord, "name" | "memberIds" | "dm">[];
  roomRoutines(botId: string): readonly Named[];
  jobs(botId: string): readonly string[];
  messengers(botId: string): readonly MessengerPlatform[];
  botApi(botId: string): boolean;
  toolServers(): Record<string, unknown>;
  commands(botId: string): readonly string[];
  enginesReady(deviceId: string): Promise<ReadonlySet<string>>;
  heldTurns(botId: string): ReadonlyArray<Pick<HeldTurn, "engine" | "engineName" | "request">>;
  laterRuns(botId: string): readonly string[];
  skills(bot: BotRecord): readonly string[];
  hasTasks(botId: string): boolean;
  spendingCap(botId: string): number | null;
  browserSession(bot: BotRecord): string;
  dataDir: string;
}

const APPS: Record<MessengerPlatform, string> = { telegram: "Telegram", discord: "Discord", sms: "SMS" };
const ownedBy = (server: unknown, botId: string) => typeof server === "object" && server !== null && "bot" in server && server.bot === botId;

const LONGEST_REQUEST_SHOWN = 80;
const shownRequest = ({ request, engineName }: Pick<HeldTurn, "request" | "engineName">) => {
  const text = (request ?? engineName).replace(/\s+/gu, " ").trim();
  return text.length > LONGEST_REQUEST_SHOWN ? `${text.slice(0, LONGEST_REQUEST_SHOWN - 1).trimEnd()}…` : text;
};

type Settings = ReadonlyArray<keyof BotRecord>;
const ON_UNLESS_FALSE = ["notifications", "suggestions", "readsOtherChats", "memoryEnabled", "memoryUpkeep", "voiceNotes", "composio", "helperModel"] as const satisfies Settings;
const OFF_UNLESS_FILLED = ["title", "description", "avatarUrl", "modelChosen", "alwaysAllow", "projects", "speakReplies", "xResearch", "parkDirectMessages", "approvePeerComms", "recordBrowserSteps", "autoStartVps"] as const satisfies Settings;
const EMPTY_MEANS_NONE = ["connectorTools", "connectorScopes", "toolScope", "mcpServers", "fallback", "peers", "outbound", "limitMode", "replyStyle", "voice", "browser", "cacheKeepWarm", "look", "takoBody", "mascotExpression", "mascotBody", "mascotFaceColor"] as const satisfies Settings;
const isFilled = (value: unknown) => (value !== null && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value));
export const hasOwnSettings = (bot: BotRecord, spendingCap: number | null, appAccounts: Record<string, string>) =>
  spendingCap !== null || isFilled(appAccounts) || ON_UNLESS_FALSE.some((name) => bot[name] === false) || OFF_UNLESS_FILLED.some((name) => isFilled(bot[name])) || EMPTY_MEANS_NONE.some((name) => bot[name] != null);

export async function staysBehind(deps: StaysBehindDeps, bot: BotRecord, deviceId: string, joinsMainBot = false): Promise<StaysBehind[]> {
  const out: StaysBehind[] = [];
  const named = (kind: StaysBehindKind, names: readonly string[]) => { if (names.length) out.push({ kind, names: [...names].sort() }); };
  const whole = (kind: StaysBehindKind, is: boolean) => { if (is) out.push({ kind, names: [] }); };
  const chats = joinsMainBot ? [] : bot.tasks ?? [];
  const names = (list: readonly Named[]) => list.map(({ name }) => name);
  const waits = deps.waits().filter((wait) => !wait.ending);
  named("messenger", deps.messengers(bot.id).map((platform) => APPS[platform]));
  named("webhook", names(deps.webhooks(bot.id)));
  named("room", names(deps.groups().filter((group) => !group.dm && group.memberIds.includes(bot.id))));
  named("roomRoutine", names(deps.roomRoutines(bot.id)));
  named("job", deps.jobs(bot.id));
  named("wait", waits.filter((wait) => wait.botId === bot.id && !deps.waitTravels(wait, deviceId)).map((wait) => wait.label));
  named("otherWait", waits.filter(({ botId, condition }) => botId !== bot.id && condition.kind === "bot_idle" && condition.botId === bot.id).map((wait) => wait.label));
  named("toolServer", Object.entries(deps.toolServers()).filter(([, server]) => ownedBy(server, bot.id)).map(([name]) => name));
  whole("macControl", bot.macControl === true);
  const ready = await deps.enginesReady(deviceId);
  named("limitTurn", deps.heldTurns(bot.id).filter(({ engine }) => joinsMainBot || !ready.has(engine)).map(shownRequest));
  named("laterRun", deps.laterRuns(bot.id));
  const { signIns, links } = await notCopied(deps.dataDir, joinsMainBot ? foldersOf(bot.id).slice(0, 1) : foldersOf(bot.id));
  named("signInFile", signIns);
  named("link", links);
  if (joinsMainBot) {
    whole("instructions", Boolean(bot.soul?.trim()));
    named("skill", deps.skills(bot));
    whole("task", deps.hasTasks(bot.id));
    whole("ownSettings", hasOwnSettings(bot, deps.spendingCap(bot.id), readAccountChoices(deps.dataDir).bots[bot.id] ?? {}));
  } else {
    named("model", [...new Map([bot, ...chats].flatMap((one) => [...(one.modelSelection ? [one.modelSelection] : []), ...(one.fallback ?? [])]).map((model) => [`${model.instanceId} ${model.model}`, model])).values()].filter(({ instanceId }) => !ready.has(instanceId)).map(({ model }) => model));
  }
  whole("botApi", deps.botApi(bot.id));
  whole("browser", existsSync(browserProfileDirectory(deps.browserSession(bot), deps.dataDir)));
  whole("phone", Object.keys(bot.phoneApps ?? {}).length > 0);
  named("folder", [...new Set([...(bot.cwd ? [bot.cwd] : []), ...chats.flatMap(({ cwd }) => (cwd && folderElsewhere(cwd, deps.dataDir) ? [cwd] : []))])]);
  whole("computer", bot.computer === "local" || bot.computer === "vm" || chats.some(({ surface, surfaceSource }) => surfaceSource !== "auto" && (surface === "local" || surface === "vm")));
  named("command", deps.commands(bot.id));
  whole("customAccess", [bot, ...chats].some(({ approvalMode }) => approvalMode === "custom"));
  return out.sort((a, b) => SHOWN_IN_ORDER.indexOf(a.kind) - SHOWN_IN_ORDER.indexOf(b.kind));
}

export const staysBehindSchema = z.array(z.object({ kind: z.enum(SHOWN_IN_ORDER), names: z.array(z.string()) }));

export const movePlan = (list: StaysBehind[]): DeviceMovePlan =>
  ({ staysBehind: list, confirm: createHash("sha256").update(JSON.stringify(list)).digest("hex").slice(0, 32) });

export function notYetTold(list: readonly StaysBehind[], told: readonly StaysBehind[]): StaysBehind[] {
  return list.flatMap(({ kind, names }) => {
    const known = told.find((one) => one.kind === kind);
    if (!known) return [{ kind, names }];
    const fresh = names.filter((name) => !known.names.includes(name));
    return fresh.length ? [{ kind, names: fresh }] : [];
  });
}

const LINE: Record<StaysBehindKind, ServerLineKey> = {
  messenger: "server.moves.stays.messenger",
  webhook: "server.moves.stays.webhook",
  room: "server.moves.stays.room",
  roomRoutine: "server.moves.stays.roomRoutine",
  job: "server.moves.stays.job",
  wait: "server.moves.stays.wait",
  otherWait: "server.moves.stays.otherWait",
  limitTurn: "server.moves.stays.limitTurn",
  laterRun: "server.moves.stays.laterRun",
  toolServer: "server.moves.stays.toolServer",
  macControl: "server.moves.stays.macControl",
  model: "server.moves.stays.model",
  botApi: "server.moves.stays.botApi",
  browser: "server.moves.stays.browser",
  phone: "server.moves.stays.phone",
  folder: "server.moves.stays.folder",
  signInFile: "server.moves.stays.signInFile",
  link: "server.moves.stays.link",
  computer: "server.moves.stays.computer",
  command: "server.moves.stays.command",
  customAccess: "server.moves.stays.customAccess",
  instructions: "server.moves.stays.instructions",
  skill: "server.moves.stays.skill",
  task: "server.moves.stays.task",
  ownSettings: "server.moves.stays.ownSettings",
  unreadList: "server.moves.stays.unreadList",
};
export function staysBehindText(list: readonly StaysBehind[], language?: string): string {
  const part = (heading: ServerLineKey, kinds: readonly StaysBehindKind[]) => {
    const items = list.filter(({ kind }) => kinds.includes(kind))
      .map(({ kind, names }) => `${serverLine(language, LINE[kind])}${names.length ? ` (${names.join(", ")})` : ""}`);
    return items.length ? [`${serverLine(language, heading)}: ${items.join(", ")}.`] : [];
  };
  return [...part("server.moves.stops", STOPS_WORKING), ...part("server.moves.setUpAgain", SET_UP_AGAIN), ...part("server.moves.notChecked", NOT_CHECKED)].join("\n");
}
