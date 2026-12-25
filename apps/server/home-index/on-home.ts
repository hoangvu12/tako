import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { reorderStable } from "../../../packages/shared/bot-order.ts";
import { writeFileAtomicIfChanged } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { Store } from "../store.ts";
import { deviceRow, indexOrder, indexRead, indexWrite, ownRows, withoutOwners, type IndexView, type OwnRows } from "./rows.ts";

const savedSchema = z.object({
  term: z.number().optional(),
  devices: z.record(z.string(), deviceRow).default({}),
  owned: z.record(z.string(), ownRows.extend({ at: z.number() })).default({}),
  order: z.array(z.string()).optional(),
});
type Saved = z.infer<typeof savedSchema>;

const oldRanks = z.record(z.string(), z.object({ rank: z.number() }));

function load(dataDir: string): Saved {
  let saved: Saved;
  try {
    saved = savedSchema.parse(JSON.parse(readFileSync(join(dataDir, "index.json"), "utf8")));
  } catch {
    saved = savedSchema.parse({});
  }
  const ranksFile = join(dataDir, "bot-order.json");
  if (!saved.order && existsSync(ranksFile)) {
    try {
      const ranks = oldRanks.parse(JSON.parse(readFileSync(ranksFile, "utf8")));
      saved.order = Object.keys(ranks).sort((a, b) => ranks[a]!.rank - ranks[b]!.rank || a.localeCompare(b));
    } catch {}
  }
  return saved;
}

const firstById = <T extends { id: string }>(rows: T[]): T[] => {
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.id) && Boolean(seen.add(row.id)));
};

export function serveIndexOnHome(deps: { dataDir: string; link: DeviceLink; isHome(): boolean; homeChosenAt(): number; store: Pick<Store, "sections" | "onChange"> }): void {
  const { link, store } = deps;
  const saved = load(deps.dataDir);
  const waiting = new Set<() => void>();
  let version = Date.now();

  const bump = () => {
    version = Math.max(version + 1, Date.now());
    writeFileAtomicIfChanged(join(deps.dataDir, "index.json"), `${JSON.stringify(saved)}\n`);
    for (const wake of waiting) wake();
  };
  const homeOnly = () => {
    if (!deps.isHome()) throw new DeviceLinkError(409, `${link.name} is not Home.`);
    if (saved.term === deps.homeChosenAt()) return;
    Object.assign(saved, { term: deps.homeChosenAt(), devices: {}, owned: {} });
    bump();
  };

  const newestFirst = () => Object.values(saved.owned).sort((a, b) => b.at - a.at);
  const everyBot = () => firstById(newestFirst().flatMap((one) => one.bots));
  const view = (): IndexView => withoutOwners({
    version,
    devices: Object.values(saved.devices),
    bots: everyBot(),
    threads: firstById(newestFirst().flatMap((one) => one.threads)),
    order: saved.order ?? [],
    sections: store.sections,
  }, link.hasLeft);

  store.onChange((change) => { if (change.type === "sections") bump(); });
  link.onLeftChanged(bump);

  const rowsOfBots = (rows: OwnRows, wanted: (botId: string) => boolean): OwnRows =>
    ({ bots: rows.bots.filter((bot) => wanted(bot.id)), threads: rows.threads.filter((thread) => !thread.hostedTask && wanted(thread.botId)) });
  const together = (one: OwnRows, other: OwnRows): OwnRows => ({ bots: [...one.bots, ...other.bots], threads: [...one.threads, ...other.threads] });

  function forgetEarlierCopies(newOwner: string, claimed: readonly string[]): void {
    for (const [owner, { bots, threads, at }] of Object.entries(saved.owned)) {
      if (owner === newOwner) continue;
      saved.owned[owner] = { bots: bots.filter((bot) => !claimed.includes(bot.id)), threads: threads.filter((thread) => thread.hostedTask || !claimed.includes(thread.botId)), at };
    }
  }

  function keepListedWhereTheyWent(before: OwnRows, leftFor: Record<string, string>): void {
    for (const { id } of before.bots) {
      const owner = leftFor[id];
      if (!owner || everyBot().some((bot) => bot.id === id)) continue;
      const left = rowsOfBots(before, (botId) => botId === id);
      const there = saved.owned[owner] ?? { bots: [], threads: [], at: 0 };
      saved.owned[owner] = { ...there, ...together(there, { bots: left.bots.map((row) => ({ ...row, owner })), threads: left.threads.map((row) => ({ ...row, owner })) }) };
    }
  }

  link.handle(indexWrite, async ({ device, arriving = [], leftFor = {}, ...written }, caller) => {
    homeOnly();
    const foreign = [...written.bots, ...written.threads].find((row) => row.owner !== caller.id);
    if (foreign) throw new DeviceLinkError(403, `${device.name} may write rows only for what it owns, not ${foreign.id}.`);
    const row = { id: caller.id, ...device };
    const { at: _at, ...before } = saved.owned[caller.id] ?? { at: 0, bots: [], threads: [] };
    const rows = together(written, rowsOfBots(before, (botId) => arriving.includes(botId) && !written.bots.some((bot) => bot.id === botId)));
    if (JSON.stringify([saved.devices[caller.id], before]) !== JSON.stringify([row, rows])) {
      saved.devices[caller.id] = row;
      saved.owned[caller.id] = { ...rows, at: Date.now() };
      forgetEarlierCopies(caller.id, written.bots.map((bot) => bot.id).filter((id) => !before.bots.some((bot) => bot.id === id)));
      keepListedWhereTheyWent(before, leftFor);
      bump();
    }
    return { version };
  });

  link.handle(indexRead, async ({ after, waitMs }) => {
    homeOnly();
    if (version === after && waitMs > 0) {
      await new Promise<void>((resolve) => {
        const wake = () => { waiting.delete(wake); clearTimeout(timer); resolve(); };
        const timer = setTimeout(wake, waitMs);
        waiting.add(wake);
      });
    }
    return version === after ? { unchanged: true as const } : view();
  });

  link.handle(indexOrder, async ({ botIds }) => {
    homeOnly();
    const listed = view().bots;
    const unknown = botIds.find((id) => !listed.some((bot) => bot.id === id));
    if (unknown) throw new DeviceLinkError(400, `unknown bot: ${unknown}`);
    const ranked = reorderStable(everyBot(), saved.order ?? []);
    saved.order = reorderStable(ranked, botIds).map((bot) => bot.id);
    bump();
    return { order: saved.order };
  });
}
