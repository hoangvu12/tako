import { z } from "zod";

import { switchSet, withSwitch, type SkillSwitches } from "../../../packages/shared/app-skills.ts";
import { appSkills, appSkillWire, carriedSkill, carriedSkillSchema, takeInSkill } from "../app-skills/list.ts";
import { ACCOUNT_ID } from "../connector-account-pick.ts";
import { readAccountChoices, replaceBotAccounts } from "../connector-account-choice.ts";
import type { LimitHold } from "../host/limit-hold.ts";
import type { RoutineGuard } from "../host/routine-guard.ts";
import type { RoutineManager } from "../routines.ts";
import type { Clock, SkillCurator } from "../skill-curator.ts";
import { carriedCapSchema, type Spend } from "../spend.ts";
import type { BotRecord, Store } from "../store.ts";
import { exportBotLedger, mergeBotLedger } from "../tracked-task-move.ts";
import { waitRecordSchema, type WaitManager, type WaitRecord } from "../waits.ts";
import { keepNotices, noticesIn, noticesSchema } from "./notices.ts";
import { memoryRowsOf, memoryRowsSchema, replaceMemoryRows } from "./memory-rows.ts";

type Where = "parcel" | "cloud-send part" | "own step" | "named beforehand" | "this device only" | "worked out again";

const BOT_FIELDS: Record<keyof BotRecord, Where> = {
  access: "parcel", autoStartVps: "parcel", cloudBackend: "parcel", createdAt: "parcel", createdBy: "parcel", limitMode: "parcel", mainThreadChoice: "parcel", mascotFaceColor: "parcel",
  modelChosen: "parcel", onlyPeopleAdded: "parcel", packageBase: "parcel", peers: "parcel", readsOtherChats: "parcel", reportsTo: "parcel", suggestions: "parcel", visibility: "parcel",
  alwaysAllow: "cloud-send part", approvalMode: "cloud-send part", approvePeerComms: "parcel", avatarCrop: "parcel", avatarFocusX: "parcel", avatarFocusY: "parcel", avatarUrl: "cloud-send part", avatarZoom: "parcel",
  browser: "parcel", cacheKeepWarm: "parcel", chiefOfStaff: "cloud-send part", color: "parcel", composio: "parcel", connectorScopes: "parcel", connectorTools: "parcel", defaultBot: "cloud-send part", description: "parcel",
  fallback: "cloud-send part", helperModel: "parcel", hidden: "cloud-send part", installedPackage: "cloud-send part", look: "parcel", mascotBody: "parcel", mascotExpression: "parcel", mcpServers: "cloud-send part", memoryEnabled: "parcel",
  memoryUpkeep: "parcel", modelSelection: "cloud-send part", name: "cloud-send part", notifications: "parcel", outbound: "parcel", emailReview: "parcel", parkDirectMessages: "parcel", pinned: "parcel", playbooks: "parcel", projects: "parcel",
  recordBrowserSteps: "parcel", replyStyle: "parcel", section: "parcel", sidebarHidden: "parcel", skillsOff: "parcel", skillsOn: "own step", soul: "cloud-send part", speakReplies: "parcel", takoBody: "parcel", title: "parcel",
  toolScope: "parcel", voice: "parcel", voiceNotes: "parcel", welcomed: "parcel", xResearch: "parcel",
  id: "own step", threadId: "own step", tasks: "own step", pinnedMessageId: "own step", rewound: "own step", unread: "own step", computer: "own step", vpsAlias: "own step", movedTo: "own step",
  browserProfile: "named beforehand", cwd: "named beforehand",
  activity: "this device only", approvalGrant: "this device only", busy: "this device only", lastProfileRequestId: "this device only", lastTeamSetupReceipt: "this device only", resumeCursors: "this device only", soulDrift: "this device only", soulHash: "this device only",
  autoApprove: "worked out again", mainThreadId: "worked out again", waitingForTeammates: "worked out again", yourAccess: "worked out again",
};
const inParcel = (record: object) => Object.fromEntries(Object.entries(record).filter(([name, value]) => value !== undefined && BOT_FIELDS[name as keyof BotRecord] === "parcel"));

const pause = z.union([z.object({ by: z.literal("cap"), capUsd: z.number(), at: z.number() }), z.object({ by: z.literal("failures"), error: z.string(), at: z.number() })]);
export const parcelSchema = z.object({
  fields: z.record(z.string(), z.unknown()),
  accounts: z.record(z.string(), z.string().regex(ACCOUNT_ID)),
  threadComputers: z.record(z.string(), z.string()),
  cap: carriedCapSchema,
  routines: z.record(z.string(), z.object({ cap: carriedCapSchema, pause: pause.nullable() })),
  waits: z.array(waitRecordSchema),
  waitsLeft: z.array(waitRecordSchema),
  heldTurns: z.array(z.unknown()),
  heldTurnsLeft: z.array(z.string()),
  ledger: z.unknown(),
  /** The ones on for it, each with its text. */
  skills: z.array(carriedSkillSchema),
  skillClocks: z.record(z.string(), z.unknown()),
  memory: memoryRowsSchema,
  notices: noticesSchema,
});
export type Parcel = z.infer<typeof parcelSchema>;

export interface ParcelDeps {
  dataDir: string;
  deviceId: string;
  store: Pick<Store, "ownBot" | "patchBot">;
  routines(): Pick<RoutineManager, "listRoutines"> | null;
  waits(): Pick<WaitManager, "all" | "adoptArrived" | "closeCardAsCancelled"> | null;
  waitTravels(wait: WaitRecord, deviceId: string): boolean;
  heldTurns: Pick<LimitHold, "waitingOf" | "adopt">;
  enginesReady(deviceId: string): Promise<ReadonlySet<string>>;
  spend: Pick<Spend, "carriedCap" | "keepCarriedCap">;
  routineGuard: Pick<RoutineGuard, "pauseOf" | "keepPause">;
  skillCurator: Pick<SkillCurator, "clocksOf" | "keepClocks">;
  threadComputers(): { of(botId: string): Record<string, string>; keep(botId: string, choices: Record<string, string>): void };
}

export function createParcels(deps: ParcelDeps) {
  const keepRoutineLimits = (routines: Parcel["routines"]) => {
    for (const [id, { cap, pause: why }] of Object.entries(routines)) {
      deps.spend.keepCarriedCap("routine", id, cap, deps.deviceId);
      if (why) deps.routineGuard.keepPause(id, why);
    }
  };
  return {
    async pack(botId: string, deviceId: string): Promise<Parcel> {
      const ready = await deps.enginesReady(deviceId);
      const held = deps.heldTurns.waitingOf(botId);
      const bot = deps.store.ownBot(botId)!;
      const waits = (deps.waits()?.all() ?? []).filter((wait) => wait.botId === botId);
      return parcelSchema.parse({
        fields: inParcel(bot),
        accounts: readAccountChoices(deps.dataDir).bots[botId] ?? {},
        threadComputers: deps.threadComputers().of(botId),
        cap: deps.spend.carriedCap("bot", botId, deps.deviceId),
        routines: Object.fromEntries((deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === botId)
          .map(({ id }) => [id, { cap: deps.spend.carriedCap("routine", id, deps.deviceId), pause: deps.routineGuard.pauseOf(id) }])),
        waits: waits.filter((wait) => deps.waitTravels(wait, deviceId)),
        waitsLeft: waits.filter((wait) => !deps.waitTravels(wait, deviceId)),
        heldTurns: held.filter((turn) => ready.has(turn.engine)),
        heldTurnsLeft: held.filter((turn) => !ready.has(turn.engine)).map((turn) => turn.threadId),
        ledger: exportBotLedger(botId),
        skills: appSkills().filter((skill) => switchSet(bot, appSkillWire(skill))).map(carriedSkill),
        skillClocks: deps.skillCurator.clocksOf(botId),
        memory: memoryRowsOf(botId),
        notices: noticesIn((bot.tasks ?? []).map(({ threadId }) => threadId)),
      });
    },
    /** On for this bot, beside the skills it has. */
    takeInSkills(botId: string, skills: Parcel["skills"]): void {
      const bot = deps.store.ownBot(botId)!;
      const switches = skills.reduce((now: SkillSwitches, carried) => {
        const skill = takeInSkill(carried, bot.name);
        return "error" in skill || switchSet(now, skill) ? now : withSwitch(now, skill, true);
      }, { skillsOn: bot.skillsOn, skillsOff: bot.skillsOff });
      deps.store.patchBot(botId, switches);
    },
    unpack(botId: string, raw: string): Parcel {
      const parcel = parcelSchema.parse(JSON.parse(raw));
      deps.store.patchBot(botId, { ...inParcel(parcel.fields), skillsOn: [] });
      this.takeInSkills(botId, parcel.skills);
      replaceBotAccounts(botId, parcel.accounts, deps.dataDir);
      deps.threadComputers().keep(botId, parcel.threadComputers);
      deps.spend.keepCarriedCap("bot", botId, parcel.cap, deps.deviceId);
      keepRoutineLimits(parcel.routines);
      deps.skillCurator.keepClocks(botId, parcel.skillClocks as Record<string, Clock>);
      replaceMemoryRows(botId, parcel.memory);
      if (parcel.ledger && !mergeBotLedger(botId, parcel.ledger)) throw new Error("The bot's tasks could not be read.");
      return parcel;
    },
    startWaiting(parcel: Parcel): void {
      keepNotices(parcel.notices);
      deps.waits()?.adoptArrived(parcel.waits as WaitRecord[]);
      for (const wait of parcel.waitsLeft as WaitRecord[]) deps.waits()?.closeCardAsCancelled(wait);
      deps.heldTurns.adopt(parcel.heldTurns, parcel.heldTurnsLeft);
    },
    takeOver({ id: botId, threadId }: Pick<BotRecord, "id" | "threadId">, { routines, waits }: Pick<Parcel, "routines" | "waits">): void {
      keepRoutineLimits(routines);
      deps.waits()?.adoptArrived((waits as WaitRecord[]).map(({ cardMessageId: _inTheOldChat, ...wait }) => ({ ...wait, botId, threadId })));
    },
  };
}

export type Parcels = ReturnType<typeof createParcels>;
