import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import type { HomeVault } from "../home/vault.ts";
import type { Store } from "../store.ts";
import type { MovedOutEntries } from "./moved-out.ts";

const TICK_MS = 15_000;
const ASK_MS = 10_000;

const whereabouts = linkRoute("bot-whereabouts", z.object({ bot: z.string().regex(/^[\w-]{1,128}$/u) }),
  z.discriminatedUnion("state", [
    z.object({ state: z.literal("deleted"), on: z.string(), msAgo: z.number() }),
    z.object({ state: z.literal("moved"), to: z.string() }),
    z.object({ state: z.literal("unknown") }),
  ]));

type Whereabouts = z.infer<typeof whereabouts.output>;

const deletionSchema = z.object({ at: z.number(), on: z.string() });
type Deletion = z.infer<typeof deletionSchema>;
const fileSchema = z.record(z.string(), deletionSchema.extend({ homeTold: z.boolean() }));

export interface DeletedBotsDeps {
  dataDir: string;
  link: Pick<DeviceLink, "id" | "call" | "handle" | "devices">;
  store: Pick<Store, "ownBot" | "onChange" | "deletedElsewhere">;
  movedOut: Pick<MovedOutEntries, "get" | "all" | "remove">;
  vault: Pick<HomeVault, "runOnHome">;
  grants: ReadonlyArray<{ revokeBot(botId: string, deletedAt: number): void }>;
  otherDevicesListing(botId: string): string[];
}

export function startDeletedBots(deps: DeletedBotsDeps): void {
  const file = join(deps.dataDir, "deleted-bots.json");
  const deleted = new Map(Object.entries(readSavedStateOrEmpty(file, fileSchema, {})));
  const save = () => writeFileAtomic(file, `${JSON.stringify(Object.fromEntries(deleted))}\n`, { mode: 0o600 });
  let running = false;

  const livesOnAnotherDevice = (bot: string, deletedOn: string) => deps.otherDevicesListing(bot).some((device) => device !== deletedOn);

  const home = deps.vault.runOnHome({
    deletedBotForgotten(bot: string, deletedOn: string, msAgo: number): boolean {
      if (deps.store.ownBot(bot)) return true;
      if (livesOnAnotherDevice(bot, deletedOn)) return false;
      for (const store of deps.grants) store.revokeBot(bot, Date.now() - msAgo);
      return true;
    },
  });

  async function tellHome(): Promise<void> {
    for (const [bot, entry] of deleted) {
      if (entry.homeTold) continue;
      if (deps.store.ownBot(bot)) {
        deleted.delete(bot);
        save();
        continue;
      }
      if (!await home.deletedBotForgotten(bot, entry.on, Date.now() - entry.at).catch(() => false)) continue;
      deleted.set(bot, { ...entry, homeTold: true });
      save();
    }
  }

  async function deletionOf(bot: string, first: string): Promise<Deletion | null> {
    const asked = new Set<string>();
    for (let device: string | undefined = first; device && !asked.has(device);) {
      asked.add(device);
      const online = deps.link.devices().some((one) => one.id === device && !one.self && one.online);
      const answer: Whereabouts | null = online ? await deps.link.call(device, whereabouts, { bot }, { timeoutMs: ASK_MS }).catch(() => null) : null;
      if (answer?.state === "deleted") return { at: Date.now() - answer.msAgo, on: answer.on };
      device = answer?.state === "moved" ? answer.to : undefined;
    }
    return null;
  }

  async function removeLeftovers(bot: string, to: string): Promise<void> {
    const deletion = deps.store.ownBot(bot) ? null : await deletionOf(bot, to);
    const own = deps.store.ownBot(bot);
    if (own && !own.movedTo) deps.movedOut.remove(bot);
    if (own || !deletion || livesOnAnotherDevice(bot, deletion.on)) return;
    deps.store.deletedElsewhere(bot);
    deleted.set(bot, { ...deletion, homeTold: false });
    save();
  }

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      await tellHome();
      for (const { botId, to } of deps.movedOut.all()) await removeLeftovers(botId, to);
    } finally {
      running = false;
    }
  }

  deps.link.handle(whereabouts, async ({ bot }): Promise<Whereabouts> => {
    if (deps.store.ownBot(bot)) return { state: "unknown" };
    const entry = deps.movedOut.get(bot);
    if (entry) return { state: "moved", to: entry.to };
    const deletion = deleted.get(bot);
    return deletion ? { state: "deleted", on: deletion.on, msAgo: Date.now() - deletion.at } : { state: "unknown" };
  });
  const run = () => void tick().catch((error: unknown) => console.warn(`deleted bots: ${error instanceof Error ? error.message : String(error)}`));
  deps.store.onChange((change) => {
    if (change.type !== "bot.deleted") return;
    deleted.set(change.botId, { at: Date.now(), on: deps.link.id, homeTold: false });
    save();
    run();
  });
  run();
  setInterval(run, TICK_MS).unref();
}
