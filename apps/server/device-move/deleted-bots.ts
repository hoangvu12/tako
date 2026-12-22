import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import type { Store } from "../store.ts";
import type { MovedOutEntries } from "./moved-out.ts";

const TICK_MS = 15_000;
const ASK_MS = 10_000;

const whereabouts = linkRoute("bot-whereabouts", z.object({ bot: z.string().regex(/^[\w-]{1,128}$/u) }),
  z.object({ state: z.enum(["deleted", "moved", "unknown"]), to: z.string().optional() }));

type Whereabouts = z.infer<typeof whereabouts.output>;

const fileSchema = z.record(z.string(), z.object({ at: z.number(), homeTold: z.boolean() }));

export interface DeletedBotsDeps {
  dataDir: string;
  link: Pick<DeviceLink, "call" | "handle" | "devices">;
  store: Pick<Store, "ownBot" | "onChange" | "deletedElsewhere">;
  movedOut: Pick<MovedOutEntries, "get" | "all">;
  /** Rejects while Home can't take it. */
  forgetOnHome(botId: string): Promise<void>;
}

/** The bots deleted here, kept so that Home hears of each one however long it is offline, and so that a Device a bot
 * once left can ask what became of it. Only a recorded deletion counts: a Device that doesn't answer says nothing. */
export function startDeletedBots(deps: DeletedBotsDeps): void {
  const file = join(deps.dataDir, "deleted-bots.json");
  const deleted = new Map(Object.entries(readSavedStateOrEmpty(file, fileSchema, {})));
  const save = () => writeFileAtomic(file, `${JSON.stringify(Object.fromEntries(deleted))}\n`, { mode: 0o600 });
  let running = false;

  async function tellHome(): Promise<void> {
    for (const [bot, entry] of deleted) {
      if (entry.homeTold) continue;
      if (deps.store.ownBot(bot)) {
        deleted.delete(bot);
        save();
        continue;
      }
      try { await deps.forgetOnHome(bot); } catch { continue; }
      deleted.set(bot, { ...entry, homeTold: true });
      save();
    }
  }

  async function wasDeleted(bot: string, first: string): Promise<boolean> {
    const asked = new Set<string>();
    for (let device: string | undefined = first; device && !asked.has(device);) {
      asked.add(device);
      const online = deps.link.devices().some((one) => one.id === device && !one.self && one.online);
      const answer: Whereabouts | null = online ? await deps.link.call(device, whereabouts, { bot }, { timeoutMs: ASK_MS }).catch(() => null) : null;
      if (answer?.state === "deleted") return true;
      device = answer?.state === "moved" ? answer.to : undefined;
    }
    return false;
  }

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      await tellHome();
      for (const { botId, to } of deps.movedOut.all()) if (await wasDeleted(botId, to)) deps.store.deletedElsewhere(botId);
    } finally {
      running = false;
    }
  }

  deps.link.handle(whereabouts, async ({ bot }): Promise<Whereabouts> => {
    if (deps.store.ownBot(bot)) return { state: "unknown" };
    const entry = deps.movedOut.get(bot);
    return entry ? { state: "moved", to: entry.to } : { state: deleted.has(bot) ? "deleted" : "unknown" };
  });
  const run = () => void tick().catch((error: unknown) => console.warn(`deleted bots: ${error instanceof Error ? error.message : String(error)}`));
  deps.store.onChange((change) => {
    if (change.type !== "bot.deleted") return;
    deleted.set(change.botId, { at: Date.now(), homeTold: false });
    save();
    run();
  });
  run();
  setInterval(run, TICK_MS).unref();
}
