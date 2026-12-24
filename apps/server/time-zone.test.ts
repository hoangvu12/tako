import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { RoutineManager, type RoutineManagerOptions } from "./routines.ts";
import { createPersonZone, IDLE_BEFORE_OTHER_ZONE_WINS_MS, knownTimeZone, TIME_ZONE_FILE } from "./time-zone.ts";

const HOME = "Asia/Bangkok", AWAY = "Europe/London";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "dusk-time-zone-"));
  dirs.push(dir);
  return dir;
};
beforeEach(() => { vi.stubEnv("TZ", "UTC"); });
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function manager(dataDir: string, now: () => number) {
  const options = {
    file: join(dataDir, "routines.json"), now, emit: () => {}, botState: () => "ready", goalState: () => "ready",
    createTask: () => ({ threadId: "thread-1" }),
    startTurn: async () => {}, startGoal: async () => {}, interruptTurn: async () => {}, interruptGoal: async () => {},
  } as unknown as RoutineManagerOptions;
  return new RoutineManager(options);
}

function server(start: string, { dataDir = tempDir(), setsServerClock = true } = {}) {
  let at = Date.parse(start);
  const now = () => at;
  const routines = manager(dataDir, now);
  const zone = createPersonZone({ dataDir, setsServerClock, now, changed: () => routines.rescheduleLocalTimes() });
  const daily = (time: string) => routines.create({ prompt: "Look at my day", botId: "bot-1", name: `Daily ${time}`, schedule: { type: "daily", time, weekdays: EVERY_DAY } }).id;
  const next = (id: string) => new Date(routines.listRoutines().find((routine) => routine.id === id)!.nextRunAt!).toISOString();
  return { dataDir, zone, routines, daily, next, wait: (ms: number) => { at += ms; }, hour: () => new Date(at).getHours() };
}

it("takes only IANA zone names the runtime knows", () => {
  for (const zone of ["UTC", "Asia/Kolkata", "Europe/London", "America/Argentina/Buenos_Aires", "Etc/GMT+5"]) expect(knownTimeZone(zone), zone).toBe(zone);
  for (const bad of ["+05:30", "IST", "Mars/Olympus_Mons", "../etc/passwd", "Asia/Kolkata\n", "", 330, null, "A".repeat(70)]) expect(knownTimeZone(bad), String(bad)).toBeNull();
});

describe("the zone a server tells time in", () => {
  it("is the server's own until the owner uses an app, then the owner's, also after a restart", () => {
    const s = server("2026-12-24T00:30:00Z");
    expect(s.zone.zone()).toBe("UTC");
    expect(s.hour()).toBe(0);
    s.zone.ownerActiveIn(HOME);
    expect(s.zone.zone()).toBe(HOME);
    expect(s.hour()).toBe(7);
    if (process.platform !== "win32") expect(statSync(join(s.dataDir, TIME_ZONE_FILE)).mode & 0o777).toBe(0o600);

    vi.stubEnv("TZ", "UTC");
    const restarted = server("2026-12-24T00:30:00Z", { dataDir: s.dataDir });
    expect(restarted.zone.zone()).toBe(HOME);
    expect(restarted.hour()).toBe(7);
  });

  it("stays the one TZ names on purpose, for routines and for the bots' clock", () => {
    const s = server("2026-12-24T00:30:00Z", { setsServerClock: false });
    const id = s.daily("08:00");
    s.zone.ownerActiveIn(HOME);
    expect(s.zone.zone()).toBe("UTC");
    expect(s.hour()).toBe(0);
    expect(s.next(id)).toBe("2026-12-24T08:00:00.000Z");
  });

  it("is not the desktop app's to set, and it still knows where the person is", () => {
    vi.stubEnv("TZ", "");
    const s = server("2026-12-24T00:30:00Z", { setsServerClock: false });
    s.zone.ownerActiveIn(HOME);
    expect(s.zone.zone()).toBe(HOME);
    expect(process.env.TZ).toBe("");
  });

  it("does not move back and forth between two devices in two zones", () => {
    const s = server("2026-12-24T00:30:00Z");
    s.zone.ownerActiveIn(HOME);
    for (let ping = 0; ping < 60; ping++) {
      s.wait(5 * 60_000);
      s.zone.ownerActiveIn(AWAY);
      expect(s.zone.zone()).toBe(HOME);
      s.zone.ownerActiveIn(HOME);
    }
  });

  it("counts a use under the zone's other name as a use of it", () => {
    const s = server("2026-12-24T00:30:00Z");
    s.zone.ownerActiveIn("Asia/Kolkata");
    s.wait(IDLE_BEFORE_OTHER_ZONE_WINS_MS - 1);
    s.zone.ownerActiveIn("Asia/Calcutta");
    s.wait(1);
    s.zone.ownerActiveIn(AWAY);
    expect(s.hour()).toBe(9);
  });

  it("follows the person once nobody used the app in the old zone for three hours", () => {
    const s = server("2026-12-24T00:30:00Z");
    s.zone.ownerActiveIn(HOME);
    s.wait(IDLE_BEFORE_OTHER_ZONE_WINS_MS - 1);
    s.zone.ownerActiveIn(AWAY);
    expect(s.zone.zone()).toBe(HOME);
    s.wait(1);
    s.zone.ownerActiveIn(AWAY);
    expect(s.zone.zone()).toBe(AWAY);
  });

  it("starts from a zone an older version saved, and from none when the file can't be read", () => {
    const dataDir = tempDir();
    writeFileSync(join(dataDir, TIME_ZONE_FILE), JSON.stringify({ version: 1, timeZone: HOME }));
    expect(server("2026-12-24T00:30:00Z", { dataDir }).zone.zone()).toBe(HOME);
    vi.stubEnv("TZ", "UTC");
    writeFileSync(join(dataDir, TIME_ZONE_FILE), JSON.stringify({ timeZone: "Mars/Olympus_Mons" }));
    expect(server("2026-12-24T00:30:00Z", { dataDir }).zone.zone()).toBe("UTC");
  });

  it("reaches a linked server the app never talks to, and the zone used last wins", () => {
    const desktop = server("2026-12-24T00:30:00Z", { setsServerClock: false });
    const linked = server("2026-12-24T00:30:00Z");
    const id = linked.daily("08:00");
    const sync = () => linked.zone.shared.write(linked.zone.shared.merge(linked.zone.shared.read(), desktop.zone.shared.read()));
    sync();
    expect(linked.zone.zone()).toBe("UTC");
    desktop.zone.ownerActiveIn(HOME);
    sync();
    expect(linked.zone.zone()).toBe(HOME);
    expect(linked.next(id)).toBe("2026-12-24T01:00:00.000Z");

    linked.wait(IDLE_BEFORE_OTHER_ZONE_WINS_MS);
    linked.zone.ownerActiveIn(AWAY);
    sync();
    expect(linked.zone.zone()).toBe(AWAY);
  });
});

it("is not stuck on the zone of a linked computer whose clock runs ahead", () => {
  const s = server("2026-12-24T00:30:00Z");
  s.zone.shared.write({ timeZone: AWAY, usedAt: Date.parse("2036-01-01T00:00:00Z") });
  expect(s.zone.zone()).toBe(AWAY);
  s.wait(IDLE_BEFORE_OTHER_ZONE_WINS_MS);
  s.zone.ownerActiveIn(HOME);
  expect(s.zone.zone()).toBe(HOME);
});

describe("routines when the server takes the person's zone", () => {
  it("moves a daily run to the person's time on the same day", () => {
    const s = server("2026-12-23T18:00:00Z");
    const id = s.daily("08:00");
    expect(s.next(id)).toBe("2026-12-24T08:00:00.000Z");
    s.zone.ownerActiveIn(HOME);
    expect(s.next(id)).toBe("2026-12-24T01:00:00.000Z");
  });

  it("keeps today's run where it was when the person's time for it has passed", () => {
    const s = server("2026-12-24T03:00:00Z");
    const id = s.daily("08:00");
    s.zone.ownerActiveIn(HOME);
    expect(s.next(id)).toBe("2026-12-24T08:00:00.000Z");
  });

  it("does not run a second time on a day that already had its run", async () => {
    const s = server("2026-12-24T07:59:00Z");
    const id = s.daily("08:00");
    s.wait(60_000);
    await s.routines.tick();
    expect(s.next(id)).toBe("2026-12-25T08:00:00.000Z");
    s.wait(3_600_000);
    s.zone.ownerActiveIn("America/New_York");
    expect(s.next(id)).toBe("2026-12-25T13:00:00.000Z");
  });

  it("moves an interval kept to some hours, and leaves cron, one-time, plain and paused ones", () => {
    const s = server("2026-10-18T12:00:00Z");
    const now = Date.parse("2026-10-18T12:00:00Z");
    const add = (name: string, schedule: Parameters<RoutineManager["create"]>[0]["schedule"], enabled = true) =>
      s.routines.create({ prompt: "Say the time", botId: "bot-1", name, enabled, schedule }).id;
    const office = add("Office hours", { type: "interval", everyMinutes: 60, anchorAt: now, window: { start: "09:00", end: "17:00" } });
    const kept = [
      add("Cron", { type: "cron", expression: "0 9 * * *", timeZone: "Europe/London" }),
      add("Once", { type: "once", at: now + 3_600_000 }),
      add("Plain", { type: "interval", everyMinutes: 30, anchorAt: now }),
      add("Paused", { type: "daily", time: "07:00", weekdays: EVERY_DAY }, false),
    ];
    const times = () => new Map(s.routines.listRoutines().map((routine) => [routine.id, routine.nextRunAt]));
    const before = times();
    s.zone.ownerActiveIn("Asia/Kolkata");
    expect(new Date(times().get(office)!).toISOString()).toBe("2026-10-19T04:00:00.000Z");
    for (const id of kept) expect(times().get(id)).toBe(before.get(id));
  });
});
