import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

import type { DeviceMovePlan, StaysBehind, StaysBehindKind } from "../../../packages/shared/device-move.ts";
import type { MessengerPlatform } from "../../../packages/shared/messengers.ts";
import { browserProfileDirectory } from "../browser-engine.ts";
import type { EngineRow } from "../device-engines.ts";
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
  engines(deviceId: string): Promise<readonly EngineRow[]>;
  browserSession(bot: BotRecord): string;
  dataDir: string;
}

const APPS: Record<MessengerPlatform, string> = { telegram: "Telegram", discord: "Discord", sms: "SMS" };
const ownedBy = (server: unknown, botId: string) => typeof server === "object" && server !== null && "bot" in server && server.bot === botId;

export async function staysBehind(deps: StaysBehindDeps, bot: BotRecord, deviceId: string): Promise<StaysBehind[]> {
  const out: StaysBehind[] = [];
  const named = (kind: StaysBehindKind, names: readonly string[]) => { if (names.length) out.push({ kind, names: [...names].sort() }); };
  const whole = (kind: StaysBehindKind, is: boolean) => { if (is) out.push({ kind, names: [] }); };
  const names = (list: readonly Named[]) => list.map(({ name }) => name);
  const waits = deps.waits().filter((wait) => !wait.ending);
  named("wait", waits.filter((wait) => wait.botId === bot.id && !deps.waitTravels(wait, deviceId)).map((wait) => wait.label));
  named("otherWait", waits.filter(({ botId, condition }) => botId !== bot.id && condition.kind === "bot_idle" && condition.botId === bot.id).map((wait) => wait.label));
  named("webhook", names(deps.webhooks(bot.id)));
  named("room", names(deps.groups().filter((group) => !group.dm && group.memberIds.includes(bot.id))));
  named("roomRoutine", names(deps.roomRoutines(bot.id)));
  named("job", deps.jobs(bot.id));
  named("messenger", deps.messengers(bot.id).map((platform) => APPS[platform]));
  whole("botApi", deps.botApi(bot.id));
  named("toolServer", Object.entries(deps.toolServers()).filter(([, server]) => ownedBy(server, bot.id)).map(([name]) => name));
  named("command", deps.commands(bot.id));
  const ready = new Set((await deps.engines(deviceId)).filter((engine) => engine.connected).map((engine) => engine.id));
  named("model", [bot.modelSelection, ...(bot.fallback ?? [])].filter(({ instanceId }) => !ready.has(instanceId)).map(({ model }) => model));
  whole("customAccess", bot.approvalMode === "custom");
  whole("computer", bot.computer === "local" || bot.computer === "vm");
  whole("macControl", bot.macControl === true);
  named("folder", bot.cwd ? [bot.cwd] : []);
  whole("browser", existsSync(browserProfileDirectory(deps.browserSession(bot), deps.dataDir)));
  whole("phone", Object.keys(bot.phoneApps ?? {}).length > 0);
  return out;
}

export const movePlan = (list: StaysBehind[]): DeviceMovePlan =>
  ({ staysBehind: list, confirm: createHash("sha256").update(JSON.stringify(list)).digest("hex").slice(0, 32) });

/** What stays now that the person was not told of. */
export function untold(list: readonly StaysBehind[], told: readonly StaysBehind[]): StaysBehind[] {
  return list.flatMap(({ kind, names }) => {
    const known = told.find((one) => one.kind === kind);
    if (!known) return [{ kind, names }];
    const fresh = names.filter((name) => !known.names.includes(name));
    return fresh.length ? [{ kind, names: fresh }] : [];
  });
}

const SAID: Record<StaysBehindKind, string> = {
  wait: "stops waiting for", otherWait: "other bots stop waiting for it", webhook: "webhooks stay, switched off", room: "leaves the rooms",
  roomRoutine: "room routines are removed", job: "background jobs stop", messenger: "chats stay with this device and stop", botApi: "its Bot API key stops working",
  toolServer: "its own tool servers stay", command: "allowed commands must be allowed again", model: "gets another AI, without", customAccess: "Custom access becomes Ask",
  computer: "its computer on this device stays", macControl: "control of this Mac ends", folder: "its working folder stays", browser: "its browser sign-ins stay",
  phone: "its access to phone apps ends",
};
export const staysBehindText = (list: readonly StaysBehind[]): string => list.map(({ kind, names }) => `${SAID[kind]}${names.length ? `: ${names.join(", ")}` : ""}`).join("\n");
