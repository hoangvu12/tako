import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { ACCOUNT_ID } from "../connector-account-pick.ts";
import { readAccountChoices, replaceBotAccounts } from "../connector-account-choice.ts";
import type { LimitHold } from "../host/limit-hold.ts";
import type { RoutineGuard } from "../host/routine-guard.ts";
import type { RoutineManager } from "../routines.ts";
import { carriedCapSchema, type Spend } from "../spend.ts";
import type { BotRecord, Store } from "../store.ts";
import { exportBotLedger, mergeBotLedger } from "../tracked-task-move.ts";
import { waitRecordSchema, type WaitManager, type WaitRecord } from "../waits.ts";

const SAME_ON_EVERY_DEVICE = [
  "autoStartVps", "cloudBackend", "createdBy", "limitMode", "mascotFaceColor", "modelChosen", "peers", "pinnedMessageId",
  "readsOtherChats", "reportsTo", "suggestions", "visibility",
] as const satisfies ReadonlyArray<keyof BotRecord>;

const BOT_FILES = [["skill-state", "imported-skills.json"], ["skill-state", "thread-skills.json"], ["mcp-state", "thread-servers.json"]] as const;

const pause = z.union([z.object({ by: z.literal("cap"), capUsd: z.number(), at: z.number() }), z.object({ by: z.literal("failures"), error: z.string(), at: z.number() })]);
export const parcelSchema = z.object({
  fields: z.partialRecord(z.enum(SAME_ON_EVERY_DEVICE), z.unknown()),
  files: z.array(z.string().nullable()).length(BOT_FILES.length),
  accounts: z.record(z.string(), z.string().regex(ACCOUNT_ID)),
  threadComputers: z.record(z.string(), z.string()),
  cap: carriedCapSchema,
  routines: z.record(z.string(), z.object({ cap: carriedCapSchema, pause: pause.nullable() })),
  waits: z.array(waitRecordSchema),
  waitsLeft: z.array(waitRecordSchema),
  heldTurns: z.array(z.unknown()),
  heldTurnsLeft: z.array(z.string()),
  ledger: z.unknown(),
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
  threadComputers(): { of(botId: string): Record<string, string>; keep(botId: string, choices: Record<string, string>): void };
}

const read = (path: string): string | null => {
  try { return readFileSync(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

export function createParcels(deps: ParcelDeps) {
  const path = (botId: string, [folder, name]: (typeof BOT_FILES)[number]) => join(deps.dataDir, folder, botId, name);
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
        fields: Object.fromEntries(SAME_ON_EVERY_DEVICE.filter((name) => bot[name] !== undefined).map((name) => [name, bot[name]])),
        files: BOT_FILES.map((file) => read(path(botId, file))),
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
      });
    },
    unpack(botId: string, raw: string): Parcel {
      const parcel = parcelSchema.parse(JSON.parse(raw));
      deps.store.patchBot(botId, parcel.fields as Partial<BotRecord>);
      parcel.files.forEach((text, index) => {
        if (text === null) return;
        const file = path(botId, BOT_FILES[index]!);
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileAtomic(file, text, { mode: 0o600 });
      });
      replaceBotAccounts(botId, parcel.accounts, deps.dataDir);
      deps.threadComputers().keep(botId, parcel.threadComputers);
      deps.spend.keepCarriedCap("bot", botId, parcel.cap, deps.deviceId);
      keepRoutineLimits(parcel.routines);
      if (parcel.ledger && !mergeBotLedger(botId, parcel.ledger)) throw new Error("The bot's tasks could not be read.");
      return parcel;
    },
    startWaiting(parcel: Parcel): void {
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
