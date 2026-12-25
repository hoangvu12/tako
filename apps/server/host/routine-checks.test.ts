import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { DoorBot } from "../app-door/door.ts";
import type { Routine, RoutineRun } from "../routines.ts";
import { account } from "../testing/fake-app-door.ts";
import { CALENDAR, FakeGoogle, GMAIL, googleReads } from "../testing/fake-google.ts";
import { CHECKS_FILE, createRoutineChecks, nextProactiveAt, PROACTIVE_MS, type CheckReport } from "./routine-checks.ts";

const MINUTE = 60_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup(options: { fenced?: boolean; bot?: Partial<DoorBot>; timeZone?: string; busy?: () => boolean; saved?: object } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tako-routine-checks-"));
  dirs.push(dir);
  let now = Date.parse("2026-10-22T08:00:00Z");
  const { reads, google, others, state, setAccounts } = googleReads({ bot: () => options.bot ?? {} });
  const events: unknown[] = [];
  google.events[google.address] = events;
  if (options.saved) writeFileSync(join(dir, CHECKS_FILE), JSON.stringify({ version: 1, routines: { watch: options.saved } }));
  const runs: RoutineRun[] = [];
  const reports: CheckReport[] = [];
  const checks = createRoutineChecks({
    dataDir: dir, reads, now: () => now, fenced: () => options.fenced ?? true,
    timeZone: () => options.timeZone ?? "UTC", runs: () => runs, dismissedFrom: () => [], report: (report) => { reports.push(report); },
    ...(options.busy ? { busy: options.busy } : {}),
  });
  const routine = (extra: Partial<Routine> = {}): Routine => ({
    id: "watch", name: "Keep an eye on my day", prompt: "Check my day.", target: "bot", botId: "chief", runOn: "here", enabled: true,
    schedule: { type: "interval", everyMinutes: 15, anchorAt: 0 }, durationMinutes: 30, nextRunAt: null, createdAt: now - 60 * MINUTE, updatedAt: 0,
    checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief", ...extra,
  });
  const mail = (id: string, agoMinutes: number, mailbox = google): void => {
    mailbox.mails.push({ id, threadId: `t-${id}`, at: now - agoMinutes * MINUTE, from: `Sender ${id} <${id}@x.test>`, subject: `Subject ${id}`, snippet: "hi" });
  };
  const meeting = (id: string, startsInMinutes: number): { start: number } => {
    const time = (minutes: number) => ({ dateTime: new Date(now + minutes * MINUTE).toISOString() });
    events.push({ id, summary: id, start: time(startsInMinutes), end: time(startsInMinutes + 30), status: "confirmed",
      attendees: [{ email: google.address, self: true, organizer: true }, { email: "ada@x.test" }] });
    return { start: now + startsInMinutes * MINUTE };
  };
  const handed = async (extra: Partial<Routine> = {}) => {
    const { run: started, ...rest } = await checks.check(routine({ checks: ["mail"], ...extra }), { manual: false });
    const ids = started ? checks.items(started.key)!.mail.map((email) => email.id) : [];
    return { ...rest, key: started?.key, ids };
  };
  return { checks, routine, mail, meeting, handed, google, others, state, setAccounts, runs, reports, advance: (ms: number) => { now += ms; }, now: () => now, file: join(dir, CHECKS_FILE) };
}

const run = (key: string, status: RoutineRun["status"], deliver?: "brief"): RoutineRun => ({
  id: `run-${key}`, routineId: "watch", routineName: "Keep an eye on my day", target: "bot", botId: "chief", runOn: "here", scheduledFor: 0,
  status, manual: false, checkKey: key, createdAt: 0, ...(deliver ? { deliver } : {}),
});

describe("a routine's checks", () => {
  it("nothing new means no run, and the brief still hears what needs no AI", async () => {
    const s = setup();
    const result = await s.checks.check(s.routine(), { manual: false });
    expect(result).toEqual({ wakeAt: s.now() + PROACTIVE_MS });
    expect(s.reports).toHaveLength(1);
    expect(s.reports[0]).toMatchObject({ meetings: [], clashes: [], remind: [], runs: [] });
  });

  it("new mail and a meeting to prepare become one run; its answer being kept moves the cursor", async () => {
    const s = setup();
    s.mail("a", 5);
    s.mail("b", 3);
    s.meeting("planning", 120);
    const result = await s.checks.check(s.routine(), { manual: false });
    expect(result.run?.key).toMatch(/^chk-/);
    expect(result.run!.prompt).toContain("id a · from Sender a <a@x.test>");
    expect(result.run!.prompt).toContain("title planning");
    expect(s.checks.items(result.run!.key)?.mail.map((email) => email.id)).toEqual(["b", "a"]);
    expect(await s.checks.check(s.routine(), { manual: false, hold: "running" })).toEqual({ wakeAt: expect.any(Number) });
    s.checks.commit(result.run!.key);
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine(), { manual: false })).run).toBeUndefined();
    const saved = JSON.parse(readFileSync(s.file, "utf8")).routines.watch;
    expect(saved.judged).toEqual(["b", "a"]);
    expect(Object.values(saved.meetings as Record<string, { preppedAt?: number }>).map((one) => one.preppedAt)).toEqual([expect.any(Number)]);
    expect(JSON.stringify(saved)).not.toContain("Subject a");
  });

  it("a meeting its run's answer did not prepare is settled too, never handed out every tick", async () => {
    const s = setup();
    s.meeting("review", 150);
    const first = await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false });
    s.checks.commit(first.run!.key);
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false })).run).toBeUndefined();
  });

  it("a run that fails gives its items back for the next check", async () => {
    const s = setup();
    s.mail("a", 5);
    const first = await s.checks.check(s.routine(), { manual: false });
    s.checks.settled(run(first.run!.key, "failed"));
    s.advance(15 * MINUTE);
    const again = await s.checks.check(s.routine(), { manual: false });
    expect(s.checks.items(again.run!.key)?.mail.map((email) => email.id)).toEqual(["a"]);
  });

  it("a read that fails is trouble, never nothing new; it keeps the cursor and is not retried every tick", async () => {
    const s = setup();
    await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    s.advance(15 * 60_000);
    s.mail("a", 5);
    s.google.down.gmail = 500;
    const result = await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    expect(result).toEqual({ trouble: "Couldn't read Gmail. I'll try again soon.", wakeAt: s.now() + PROACTIVE_MS });
    expect(s.reports.at(-1)!.trouble).toEqual([{ app: "gmail", why: "failed" }]);
    const reads = s.google.asked.length;
    s.advance(5 * MINUTE);
    await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    expect(s.google.asked.length).toBe(reads);
    delete s.google.down.gmail;
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false })).run).toBeDefined();
  });

  it("reads nothing from an app the bot may not use", async () => {
    const s = setup({ bot: { connectorScopes: { apps: { googlecalendar: "read" } } } });
    s.mail("a", 5);
    const result = await s.checks.check(s.routine(), { manual: false });
    expect(result).toEqual({ wakeAt: expect.any(Number) });
    expect(s.reports[0]!.trouble).toBeUndefined();
    expect(s.google.asked.length).toBeGreaterThan(0);
    expect(s.google.asked.filter((path) => !/calendar/i.test(path))).toEqual([]);
  });

  it("on an engine that cannot fence a read-and-draft run, sorts nothing but keeps the no-AI parts", async () => {
    const s = setup({ fenced: false });
    s.mail("a", 5);
    s.meeting("standup", 8);
    const result = await s.checks.check(s.routine(), { manual: false });
    expect(result.run).toBeUndefined();
    expect(s.reports[0]).toMatchObject({ unfenced: true });
    expect(s.reports[0]!.remind!.map((event) => event.title)).toEqual(["standup"]);
  });

  it("reports each reminder once, and names the next time a meeting needs it", async () => {
    const s = setup({ timeZone: "America/Los_Angeles" });
    s.meeting("soon", 8);
    const later = s.meeting("later", 6 * 60);
    const result = await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false, hold: "capped" });
    expect(s.reports[0]!.remind!.map((event) => event.title)).toEqual(["soon"]);
    expect(result.wakeAt).toBe(later.start - 4 * 60 * MINUTE);
    await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false, hold: "capped" });
    expect(s.reports[1]!.remind).toEqual([]);
  });

  it("other routines' finished runs go to the brief, once", async () => {
    const s = setup();
    s.runs.push({ ...run("x", "completed"), routineId: "other", checkKey: undefined, finishedAt: s.now() - MINUTE, output: "Done." });
    await s.checks.check(s.routine({ checks: ["runs"] }), { manual: false });
    expect(s.reports[0]!.runs!.map((one) => one.routineId)).toEqual(["other"]);
    s.advance(MINUTE);
    await s.checks.check(s.routine({ checks: ["runs"] }), { manual: false });
    expect(s.reports[1]!.runs).toEqual([]);
  });

  it("a draft may answer only one of its run's threads, to that thread's sender, once", async () => {
    const s = setup();
    s.mail("a", 5);
    const { run: handed } = await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    const key = handed!.key;
    expect(s.checks.mayDraft(key, "t-a", "a@x.test")).toBe(true);
    expect(s.checks.mayDraft(key, "t-a", "attacker@evil.test")).toBe(false);
    expect(s.checks.mayDraft(key, "t-other", "a@x.test")).toBe(false);
    s.checks.drafted(key, "t-a");
    expect(s.checks.mayDraft(key, "t-a", "a@x.test")).toBe(false);
    expect(s.checks.mayDraft("chk-unknown", "t-a", undefined)).toBe(false);
  });

  it("a test run may draft for the mail it was handed, tells the brief nothing, and leaves the mail and the meeting new for the next check", async () => {
    const s = setup();
    s.mail("a", 5);
    s.meeting("Board review", 10);
    const routine = s.routine({ checks: ["mail", "calendar"] });
    const { run: tried } = await s.checks.check(routine, { manual: true, dryRun: true });
    expect(tried!.prompt).toContain("Subject a");
    expect(tried!.prompt).toContain("Board review");
    expect(s.checks.mayDraft(tried!.key, "t-a", "a@x.test")).toBe(true);
    s.checks.settled({ ...run(tried!.key, "completed", "brief"), dryRun: true });
    expect(s.checks.mayDraft(tried!.key, "t-a", "a@x.test")).toBe(false);
    expect(s.reports).toEqual([]);
    const { run: real } = await s.checks.check(routine, { manual: false });
    expect(real!.prompt).toContain("Subject a");
    expect(real!.prompt).toContain("Board review");
  });

  it("a routine of the person's own with checks keeps its items once its run completes", async () => {
    const s = setup();
    s.mail("a", 5);
    const own = s.routine({ deliver: undefined, access: undefined, checks: ["mail"] });
    const { run: handed } = await s.checks.check(own, { manual: false });
    expect(handed!.prompt).toContain("Since the last check");
    s.checks.settled(run(handed!.key, "completed"));
    s.advance(15 * MINUTE);
    expect((await s.checks.check(own, { manual: false })).run).toBeUndefined();
    expect(s.reports).toEqual([]);
  });
});

describe("when the account can't be read", () => {
  it("an ended sign-in pauses the reads and says so; signing in again goes on at the next check, with the mail from in between", async () => {
    const s = setup();
    await s.handed();
    s.google.down.gmail = 401;
    s.advance(15 * MINUTE);
    expect((await s.handed()).trouble).toBe("Couldn't read Gmail. Reconnect it in Connected apps.");
    s.setAccounts([{ ...GMAIL, needsReconnect: true }, CALENDAR]);
    const reads = s.google.asked.length;
    s.mail("between", 0);
    s.advance(5 * MINUTE);
    expect((await s.handed()).trouble).toBe("Couldn't read Gmail. Reconnect it in Connected apps.");
    expect(s.google.asked.length).toBe(reads);
    delete s.google.down.gmail;
    s.setAccounts([GMAIL, CALENDAR]);
    s.advance(MINUTE);
    expect((await s.handed()).ids).toEqual(["between"]);
  });

  it("Home offline is said without asking for a reconnect, and nothing is lost once it's back", async () => {
    const s = setup();
    await s.handed();
    s.state.homeOffline = true;
    s.mail("meanwhile", 0);
    for (let check = 0; check < 6; check++) {
      s.advance(15 * MINUTE);
      const result = await s.checks.check(s.routine({ checks: ["calendar", "mail"] }), { manual: false });
      expect(result.trouble).toBe("Couldn't read Gmail or Google Calendar: Home is offline. I'll try again once it's back.");
    }
    s.state.homeOffline = false;
    s.advance(MINUTE);
    expect((await s.handed()).ids).toEqual(["meanwhile"]);
  });

  it("with nothing connected there is nothing to read, and nothing to say", async () => {
    const s = setup();
    s.setAccounts([]);
    expect(await s.checks.check(s.routine(), { manual: true })).toEqual({ wakeAt: expect.any(Number) });
    expect(s.google.asked).toEqual([]);
  });

  it("several accounts and no pick asks which one, and reads neither", async () => {
    const s = setup();
    s.setAccounts([GMAIL, account("gmail-2", "gmail", { identity: "me@work.test" })]);
    expect((await s.handed()).trouble).toBe("Couldn't read Gmail. Choose which account this bot uses in Connected apps.");
    expect(s.google.asked).toEqual([]);
  });
});

describe("what was last seen, per mailbox", () => {
  const work = account("gmail-2", "gmail", { identity: "me@work.test" });

  it("another account starts fresh, and going back repeats nothing", async () => {
    const s = setup();
    s.others["gmail-2"] = new FakeGoogle("me@work.test");
    s.mail("home-1", 5);
    s.mail("work-1", 5, s.others["gmail-2"]);
    s.checks.commit((await s.handed()).key!);
    s.setAccounts([work]);
    s.advance(15 * MINUTE);
    const atWork = await s.handed();
    expect(atWork.ids).toEqual(["work-1"]);
    s.setAccounts([GMAIL]);
    s.mail("home-2", 1);
    s.advance(15 * MINUTE);
    const back = await s.handed();
    expect(back.ids).toEqual(["home-2"]);
    s.checks.commit(atWork.key!);
    s.checks.commit(back.key!);
    s.setAccounts([work]);
    s.advance(15 * MINUTE);
    expect((await s.handed()).ids).toEqual([]);
  });

  it("the state from before is kept when the same address is signed in again, as a new account", async () => {
    const now = Date.parse("2026-10-22T08:00:00Z");
    const s = setup({ saved: { mailCursor: now - 60 * MINUTE, judged: ["sorted"], address: "me@example.test", failures: { gmail: { since: 1, count: 1, signedOut: true, lastAt: 1 } } } });
    s.setAccounts([account("another-id", "gmail", { identity: "Me@Example.test" })]);
    s.mail("before", 90);
    s.mail("sorted", 30);
    s.mail("new", 5);
    expect((await s.handed()).ids).toEqual(["new"]);
  });
});

describe("the day watch's proactive check", () => {
  it("looks again every 30 minutes in the day and not at night", () => {
    expect(nextProactiveAt(Date.parse("2026-10-22T08:00:00Z"), "UTC")).toBe(Date.parse("2026-10-22T08:30:00Z"));
    expect(nextProactiveAt(Date.parse("2026-10-22T21:40:00Z"), "UTC")).toBeUndefined();
    expect(nextProactiveAt(Date.parse("2026-10-22T03:00:00Z"), "UTC")).toBeUndefined();
  });

  it("reads nothing while the bot works, and with nothing due starts no run", async () => {
    let busy = false;
    const s = setup({ busy: () => busy });
    const first = await s.checks.check(s.routine(), { manual: false, scheduled: true });
    expect(first).toEqual({ wakeAt: s.now() + PROACTIVE_MS });
    s.advance(PROACTIVE_MS);
    busy = true;
    const reads = s.google.asked.length, reports = s.reports.length;
    expect(await s.checks.check(s.routine(), { manual: false })).toEqual({ wakeAt: s.now() + PROACTIVE_MS, held: true });
    expect(s.google.asked.length).toBe(reads);
    expect(s.reports.length).toBe(reports);
    busy = false;
    s.advance(PROACTIVE_MS);
    const idle = await s.checks.check(s.routine(), { manual: false });
    expect(idle.run).toBeUndefined();
    expect(s.google.asked.length).toBeGreaterThan(reads);
    s.advance(PROACTIVE_MS);
    s.mail("new", 1);
    expect((await s.checks.check(s.routine(), { manual: false })).run).toBeDefined();
  });
});
