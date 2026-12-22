import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { ACCOUNT_ID } from "../connector-account-pick.ts";
import { readAccountChoices, setBotAccounts } from "../connector-account-choice.ts";
import type { RoutineGuard } from "../host/routine-guard.ts";
import type { RoutineManager } from "../routines.ts";
import type { Spend } from "../spend.ts";
import type { BotRecord, Store } from "../store.ts";
import { exportBotLedger, mergeBotLedger } from "../tracked-task-move.ts";
import { waitRecordSchema, type WaitManager, type WaitRecord } from "../waits.ts";

/** What a bot's record holds that means the same on every Device and the copied parts leave out. */
const FIELDS = [
  "autoStartVps", "cloudBackend", "createdBy", "limitMode", "mascotFaceColor", "modelChosen", "peers", "pinnedMessageId",
  "readsOtherChats", "reportsTo", "suggestions", "visibility",
] as const satisfies ReadonlyArray<keyof BotRecord>;

const BOT_FILES = [["skill-state", "imported-skills.json"], ["skill-state", "thread-skills.json"], ["mcp-state", "thread-servers.json"]] as const;

const cap = z.number().positive().nullable();
const pause = z.union([z.object({ by: z.literal("cap"), capUsd: z.number(), at: z.number() }), z.object({ by: z.literal("failures"), error: z.string(), at: z.number() })]);
const parcelSchema = z.object({
  fields: z.partialRecord(z.enum(FIELDS), z.unknown()),
  files: z.array(z.string().nullable()).length(BOT_FILES.length),
  accounts: z.record(z.string(), z.string().regex(ACCOUNT_ID)),
  threadComputers: z.record(z.string(), z.string()),
  cap,
  routines: z.record(z.string(), z.object({ cap, pause: pause.nullable() })),
  waits: z.array(waitRecordSchema),
  waitsLeft: z.array(waitRecordSchema),
  ledger: z.unknown(),
});
export type Parcel = z.infer<typeof parcelSchema>;

export interface ParcelDeps {
  dataDir: string;
  store: Pick<Store, "ownBot" | "patchBot">;
  routines(): Pick<RoutineManager, "listRoutines"> | null;
  waits(): Pick<WaitManager, "all" | "adopt" | "settle"> | null;
  waitTravels(wait: WaitRecord, deviceId: string): boolean;
  spend: Pick<Spend, "caps" | "setCap">;
  routineGuard: Pick<RoutineGuard, "pauseOf" | "keepPause">;
  threadComputers(): { of(botId: string): Record<string, string>; keep(botId: string, choices: Record<string, string>): void };
}

const read = (path: string): string | null => {
  try { return readFileSync(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

/** What the copy of a bot does not hold: packed on the Device it leaves, unpacked where it arrives. Unpacking the same
 * parcel twice gives the same bot. */
export function createParcels(deps: ParcelDeps) {
  const path = (botId: string, [folder, name]: (typeof BOT_FILES)[number]) => join(deps.dataDir, folder, botId, name);
  return {
    pack(botId: string, deviceId: string): Parcel {
      const bot = deps.store.ownBot(botId)!;
      const waits = (deps.waits()?.all() ?? []).filter((wait) => wait.botId === botId);
      const caps = deps.spend.caps();
      return parcelSchema.parse({
        fields: Object.fromEntries(FIELDS.filter((name) => bot[name] !== undefined).map((name) => [name, bot[name]])),
        files: BOT_FILES.map((file) => read(path(botId, file))),
        accounts: readAccountChoices(deps.dataDir).bots[botId] ?? {},
        threadComputers: deps.threadComputers().of(botId),
        cap: caps.bots[botId] ?? null,
        routines: Object.fromEntries((deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === botId)
          .map(({ id }) => [id, { cap: caps.routines[id] ?? null, pause: deps.routineGuard.pauseOf(id) }])),
        waits: waits.filter((wait) => deps.waitTravels(wait, deviceId)),
        waitsLeft: waits.filter((wait) => !deps.waitTravels(wait, deviceId)),
        ledger: exportBotLedger(botId),
      });
    },
    unpack(botId: string, raw: string): void {
      const parcel = parcelSchema.parse(JSON.parse(raw));
      deps.store.patchBot(botId, parcel.fields as Partial<BotRecord>);
      parcel.files.forEach((text, index) => {
        if (text === null) return;
        const file = path(botId, BOT_FILES[index]!);
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileAtomic(file, text, { mode: 0o600 });
      });
      setBotAccounts(botId, parcel.accounts, deps.dataDir);
      deps.threadComputers().keep(botId, parcel.threadComputers);
      deps.spend.setCap({ kind: "bot", id: botId, usd: parcel.cap });
      for (const [id, routine] of Object.entries(parcel.routines)) {
        deps.spend.setCap({ kind: "routine", id, usd: routine.cap });
        if (routine.pause) deps.routineGuard.keepPause(id, routine.pause);
      }
      if (parcel.ledger && !mergeBotLedger(botId, parcel.ledger)) throw new Error("The bot's tasks could not be read.");
      deps.waits()?.adopt(parcel.waits as WaitRecord[]);
      for (const wait of parcel.waitsLeft as WaitRecord[]) deps.waits()?.settle(wait);
    },
  };
}

export type Parcels = ReturnType<typeof createParcels>;
