import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { DoorBot } from "../app-door/door.ts";
import type { Routine, RoutineRun } from "../routines.ts";
import { account } from "../testing/fake-app-door.ts";
import { CALENDAR, FakeGoogle, GMAIL, googleReads } from "../testing/fake-google.ts";
import { CHECKS_FILE, createRoutineChecks } from "./routine-checks.ts";

const MINUTE = 60_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup(options: { fenced?: boolean; bot?: Partial<DoorBot>; saved?: object } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tako-routine-checks-"));
  dirs.push(dir);
  let now = Date.parse("2026-10-22T08:00:00Z");
  const { reads, google, others, state, setAccounts } = googleReads({ bot: () => options.bot ?? {} });
  const events: unknown[] = [];
  google.events[google.address] = events;
  if (options.saved) writeFileSync(join(dir, CHECKS_FILE), JSON.stringify({ version: 1, routines: { watch: options.saved } }));
  const runs: RoutineRun[] = [];
  const checks = createRoutineChecks({
    dataDir: dir, reads, now: () => now, fenced: () => options.fenced ?? true,
    timeZone: () => "UTC", runs: () => runs,
  });
  const routine = (extra: Partial<Routine> = {}): Routine => ({
    id: "watch", name: "My day", prompt: "Check my day.", target: "bot", botId: "chief", runOn: "here", enabled: true,
    schedule: { type: "interval", everyMinutes: 15, anchorAt: 0 }, durationMinutes: 30, nextRunAt: null, createdAt: now - 60 * MINUTE, updatedAt: 0,
    checks: ["calendar", "mail", "runs"], access: "read-and-draft", ...extra,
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
    const ids = [...(started?.prompt ?? "").matchAll(/^id (\S+) · from /gm)].map(([, id]) => id);
    return { ...rest, key: started?.key, ids };
  };
  return { checks, routine, mail, meeting, handed, google, others, state, setAccounts, runs, advance: (ms: number) => { now += ms; }, now: () => now, file: join(dir, CHECKS_FILE) };
}

const run = (key: string, status: RoutineRun["status"]): RoutineRun => ({
  id: `run-${key}`, routineId: "watch", routineName: "My day", target: "bot", botId: "chief", runOn: "here", scheduledFor: 0,
  status, manual: false, checkKey: key, createdAt: 0,
});

describe("a routine's checks", () => {
  it("nothing new means no run", async () => {
    const s = setup();
    expect(await s.checks.check(s.routine(), { manual: false })).toEqual({});
  });

  it("new mail and a meeting to prepare become one run; its completion moves the cursor", async () => {
    const s = setup();
    s.mail("a", 5);
    s.mail("b", 3);
    s.meeting("planning", 120);
    const result = await s.checks.check(s.routine(), { manual: false });
    expect(result.run?.key).toMatch(/^chk-/);
    expect(result.run!.prompt).toContain("id a · from Sender a <a@x.test>");
    expect(result.run!.prompt).toContain("title planning");
    expect(result.run!.prompt.indexOf("id b · from")).toBeLessThan(result.run!.prompt.indexOf("id a · from"));
    expect(await s.checks.check(s.routine(), { manual: false, hold: "running" })).toEqual({});
    s.checks.settled(run(result.run!.key, "completed"));
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine(), { manual: false })).run).toBeUndefined();
    const saved = JSON.parse(readFileSync(s.file, "utf8")).routines.watch;
    expect(saved.judged).toEqual(["b", "a"]);
    expect(Object.values(saved.meetings as Record<string, { preppedAt?: number }>).map((one) => one.preppedAt)).toEqual([expect.any(Number)]);
    expect(JSON.stringify(saved)).not.toContain("Subject a");
  });

  it("a meeting a completed run was handed is never handed out again", async () => {
    const s = setup();
    s.meeting("review", 150);
    const first = await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false });
    s.checks.settled(run(first.run!.key, "completed"));
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false })).run).toBeUndefined();
  });

  it("a run that fails gives its items back for the next check", async () => {
    const s = setup();
    s.mail("a", 5);
    const first = await s.checks.check(s.routine(), { manual: false });
    s.checks.settled(run(first.run!.key, "failed"));
    s.advance(15 * MINUTE);
    expect((await s.handed()).ids).toEqual(["a"]);
  });

  it("a run the person stopped keeps its mail and meeting handled, and new mail still comes", async () => {
    const s = setup();
    s.mail("a", 5);
    s.meeting("planning", 120);
    const first = await s.checks.check(s.routine(), { manual: false });
    s.checks.settled({ ...run(first.run!.key, "cancelled"), stoppedByPerson: true });
    s.advance(15 * MINUTE);
    expect((await s.checks.check(s.routine(), { manual: false })).run).toBeUndefined();
    s.advance(15 * MINUTE);
    s.mail("b", 1);
    expect((await s.handed()).ids).toEqual(["b"]);
  });

  it("a read that fails is trouble, never nothing new; it keeps the cursor and is not retried every tick", async () => {
    const s = setup();
    await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    s.advance(15 * 60_000);
    s.mail("a", 5);
    s.google.down.gmail = 500;
    const result = await s.checks.check(s.routine({ checks: ["mail"] }), { manual: false });
    expect(result).toEqual({ trouble: "Couldn't read Gmail. I'll try again soon." });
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
    expect(result).toEqual({});
    expect(s.google.asked.length).toBeGreaterThan(0);
    expect(s.google.asked.filter((path) => !/calendar/i.test(path))).toEqual([]);
  });

  it("on an engine that cannot fence a read-and-draft run, hands nothing to the AI", async () => {
    const s = setup({ fenced: false });
    s.mail("a", 5);
    s.meeting("standup", 8);
    expect((await s.checks.check(s.routine(), { manual: false })).run).toBeUndefined();
    expect((await s.checks.check(s.routine({ access: undefined, checks: ["calendar"] }), { manual: false })).run!.prompt).toContain("title standup");
  });

  it("names the next time a meeting needs a prep", async () => {
    const s = setup();
    const later = s.meeting("later", 6 * 60);
    expect(await s.checks.check(s.routine({ checks: ["calendar"] }), { manual: false })).toEqual({ wakeAt: later.start - 4 * 60 * MINUTE });
  });

  it("other routines' finished runs reach the routine once", async () => {
    const s = setup();
    s.runs.push({ ...run("x", "completed"), routineId: "other", checkKey: undefined, finishedAt: s.now() - MINUTE, output: "Done." });
    const first = await s.checks.check(s.routine({ checks: ["runs"] }), { manual: false });
    expect(first.run!.prompt).toContain("Done.");
    s.checks.settled(run(first.run!.key, "completed"));
    s.advance(MINUTE);
    expect((await s.checks.check(s.routine({ checks: ["runs"] }), { manual: false })).run).toBeUndefined();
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

  it("a test run may draft for the mail it was handed, and leaves the mail and the meeting new for the next check", async () => {
    const s = setup();
    s.mail("a", 5);
    s.meeting("Board review", 10);
    const routine = s.routine({ checks: ["mail", "calendar"] });
    const { run: tried } = await s.checks.check(routine, { manual: true, dryRun: true });
    expect(tried!.prompt).toContain("Subject a");
    expect(tried!.prompt).toContain("Board review");
    expect(s.checks.mayDraft(tried!.key, "t-a", "a@x.test")).toBe(true);
    s.checks.settled({ ...run(tried!.key, "completed"), dryRun: true });
    expect(s.checks.mayDraft(tried!.key, "t-a", "a@x.test")).toBe(false);
    const { run: real } = await s.checks.check(routine, { manual: false });
    expect(real!.prompt).toContain("Subject a");
    expect(real!.prompt).toContain("Board review");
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
    expect(await s.checks.check(s.routine(), { manual: true })).toEqual({});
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
    s.checks.settled(run((await s.handed()).key!, "completed"));
    s.setAccounts([work]);
    s.advance(15 * MINUTE);
    const atWork = await s.handed();
    expect(atWork.ids).toEqual(["work-1"]);
    s.setAccounts([GMAIL]);
    s.mail("home-2", 1);
    s.advance(15 * MINUTE);
    const back = await s.handed();
    expect(back.ids).toEqual(["home-2"]);
    s.checks.settled(run(atWork.key!, "completed"));
    s.checks.settled(run(back.key!, "completed"));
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
