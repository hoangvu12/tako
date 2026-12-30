import { readFileSync } from "node:fs";

import { z } from "zod";

import type { SharedListGap } from "../../../packages/shared/home.ts";
import { writeFileAtomicIfChanged } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { indexOrder, indexRead, indexWrite, savedView, withoutOwners, type IndexView, type KnownView, type WrittenRows } from "./rows.ts";

const WRITE_AFTER_MS = 150;
const WATCH_WAIT_MS = 15_000;
const READ_TIMEOUT_MS = 2_500;
const RETRY_MS = 2_000;
const HOME_CHECK_MS = 200;

const lastListSchema = z.object({ home: z.string(), view: savedView });

function readLastList(file: string): z.infer<typeof lastListSchema> | null {
  try {
    return lastListSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

export function indexHome(link: Pick<DeviceLink, "devices">, chosen: string | null): string | null {
  const devices = link.devices();
  if (chosen) return chosen;
  if (!devices.some((device) => !device.self)) return null;
  return devices.filter((device) => device.online).map((device) => device.id).sort()[0] ?? null;
}

export interface HomeIndex {
  lastRead(): KnownView | null;
  gap(): SharedListGap;
  awaitsRows(): boolean;
  readNow(): Promise<void>;
  writeOwnRowsSoon(): void;
  placeBotsKeepingOthers(botIds: string[]): Promise<void>;
}

export function startHomeIndex(deps: {
  link: DeviceLink;
  lastListFile: string;
  home(): string | null;
  ownRows(): Promise<WrittenRows>;
  changed(view: KnownView | null, before: KnownView | null): void;
}): HomeIndex {
  const { link } = deps;
  const lastList = readLastList(deps.lastListFile);
  let fromHome: KnownView | null = lastList?.view ?? null;
  let mirror: KnownView | null = fromHome && withoutOwners(fromHome, link.hasLeft);
  let rowsFrom: string | null = lastList?.home ?? null;
  let reachedHome: string | null = null;
  let written: { home: string; rows: string } | null = null;
  let writing = false;
  let writeAgain = false;
  let lastWriteLost = false;
  let waitingForRead: Array<() => void> = [];
  let retryNow = () => {};

  function withRowsNotWrittenThereYet(view: IndexView, home: string): IndexView {
    if (!fromHome) return view;
    const wroteThere = new Set([...view.devices, ...(rowsFrom === home ? fromHome.devices : [])].map((device) => device.id));
    const { bots, threads } = withoutOwners(fromHome, (owner) => wroteThere.has(owner));
    const without = <Row extends { id: string }>(rows: Row[], known: Row[]) => rows.filter((row) => !known.some((one) => one.id === row.id));
    return { ...view, bots: [...view.bots, ...without(bots, view.bots)], threads: [...view.threads, ...without(threads, view.threads)] };
  }

  const take = (view: KnownView | null) => {
    const before = mirror;
    fromHome = view;
    mirror = view && withoutOwners(view, link.hasLeft);
    if (JSON.stringify(before) !== JSON.stringify(mirror)) deps.changed(mirror, before);
  };
  link.onLeftChanged(() => take(fromHome));

  async function write(): Promise<void> {
    const home = deps.home();
    if (!home) return;
    const rows = await deps.ownRows();
    const text = JSON.stringify(rows);
    if (written?.home === home && written.rows === text) return;
    const self = link.devices().find((device) => device.self)!;
    await link.call(home, indexWrite, { device: { name: self.name, alwaysOn: self.alwaysOn }, ...rows }, { timeoutMs: READ_TIMEOUT_MS * 2 });
    written = { home, rows: text };
    lastWriteLost = false;
  }
  const writeOwnRowsSoon = () => {
    if (writing) {
      writeAgain = true;
      return;
    }
    writing = true;
    void new Promise((resolve) => setTimeout(resolve, WRITE_AFTER_MS))
      .then(write)
      .catch(() => {
        written = null;
        setTimeout(writeOwnRowsSoon, lastWriteLost ? RETRY_MS : 0);
        lastWriteLost = true;
      })
      .finally(() => {
        writing = false;
        if (!writeAgain) return;
        writeAgain = false;
        writeOwnRowsSoon();
      });
  };

  function keepLastList(home: string, view: KnownView): void {
    try {
      writeFileAtomicIfChanged(deps.lastListFile, `${JSON.stringify({ home, view: savedView.parse(view) })}\n`, { durable: false });
    } catch (error) {
      console.error("the list from Home could not be saved for the next start", error);
    }
  }

  async function read(home: string, after: number, waitMs: number): Promise<boolean> {
    try {
      const answer = await link.call(home, indexRead, { after, waitMs }, { timeoutMs: waitMs + READ_TIMEOUT_MS });
      const unchanged = "unchanged" in answer;
      if (deps.home() !== home || (unchanged && rowsFrom !== home)) return false;
      reachedHome = home;
      if (!unchanged) {
        const view = withRowsNotWrittenThereYet(answer, home);
        take(view);
        keepLastList(home, view);
      }
      rowsFrom = home;
      if (!fromHome?.devices.some((device) => device.id === link.id)) {
        written = null;
        writeOwnRowsSoon();
      }
      return true;
    } catch {
      if (reachedHome === home) reachedHome = null;
      return false;
    }
  }

  async function untilHomeMoves<T>(from: string | null, work: Promise<T>): Promise<T | "moved"> {
    let check: ReturnType<typeof setInterval> | undefined;
    const moved = new Promise<"moved">((resolve) => {
      check = setInterval(() => { if (deps.home() !== from) resolve("moved"); }, HOME_CHECK_MS);
    });
    try {
      return await Promise.race([work, moved]);
    } finally {
      clearInterval(check);
    }
  }

  async function watch(): Promise<void> {
    for (;;) {
      const home = deps.home();
      if (home && written?.home !== home) writeOwnRowsSoon();
      const reachedBefore = home !== null && reachedHome === home;
      const answered = home ? await untilHomeMoves(home, read(home, mirror && reachedHome === home ? mirror.version : 0, WATCH_WAIT_MS)) : false;
      if (deps.home() !== home) continue;
      for (const goOn of waitingForRead.splice(0)) goOn();
      if (!answered && !reachedBefore) await untilHomeMoves(home, new Promise<void>((resolve) => {
        retryNow = resolve;
        setTimeout(resolve, RETRY_MS);
      }));
    }
  }
  void watch();

  const awaitsRows = () => link.devices().some((device) => !device.self && device.online && !mirror?.devices.some((one) => one.id === device.id));

  return {
    lastRead: () => mirror,
    gap() {
      const home = deps.home();
      return !home || reachedHome === home ? null : "home-unreachable";
    },
    awaitsRows,
    readNow: () => new Promise<void>((resolve) => {
      const goOn = () => { if (reachedHome === deps.home() && awaitsRows()) waitingForRead.push(goOn); else resolve(); };
      waitingForRead.push(goOn);
      setTimeout(() => {
        waitingForRead = waitingForRead.filter((one) => one !== goOn);
        resolve();
      }, READ_TIMEOUT_MS);
      retryNow();
    }),
    writeOwnRowsSoon,
    async placeBotsKeepingOthers(botIds) {
      const home = deps.home();
      if (!home) throw new Error("no Home");
      await write();
      await link.call(home, indexOrder, { botIds });
      await read(home, 0, 0);
    },
  };
}
