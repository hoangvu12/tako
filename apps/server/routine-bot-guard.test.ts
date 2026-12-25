import { describe, expect, it } from "vite-plus/test";

import type { RoutineRequestDefinition } from "../../packages/shared/routine-request.ts";
import { duplicateOf, duplicateRefusal, endsOnReport, guardBotDefinition, looksOneOff, MAX_PENDING_ONCE, onceSiblingOf, PENDING_ONCE_DAYS, onceSiblingRefusal, repeatRefusal, WATCH_MAX_DAYS, watchExpired } from "./routine-bot-guard.ts";

const NOW = Date.parse("2026-11-20T10:00:00Z");
const DAY = 24 * 60 * 60_000;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const def = (over: Partial<RoutineRequestDefinition>): RoutineRequestDefinition => ({
  name: "Morning note", instructions: "Write me a short note.", schedule: { type: "daily", time: "09:00", weekdays: ALL }, runOn: "here", durationMinutes: 30, ...over,
});

describe("bot routine defaults", () => {
  it("keeps the times and days the bot asked for", () => {
    for (const schedule of [
      { type: "daily" as const, time: "09:00", weekdays: ALL },
      { type: "cron" as const, expression: "30 9 * * *", timeZone: "UTC" },
      { type: "interval" as const, everyMinutes: 30 },
    ]) {
      expect(guardBotDefinition(def({ name: "Digest", instructions: "Summarize my work inbox and Slack.", schedule }), NOW).schedule).toEqual(schedule);
    }
  });

  it("gives a one-off watch an end 30 days on, but not one that repeats", () => {
    const watch = guardBotDefinition(def({ name: "iPad watch", instructions: "Check apple.com and tell me when the new iPad ships.", schedule: { type: "interval", everyMinutes: 60 } }), NOW);
    expect(watch.schedule).toMatchObject({ endsAt: NOW + WATCH_MAX_DAYS * DAY });
    const feed = guardBotDefinition(def({ name: "HN", instructions: "Tell me every time a new post about Rust appears.", schedule: { type: "interval", everyMinutes: 60 } }), NOW);
    expect(feed.schedule).not.toHaveProperty("endsAt");
  });

  it("tells one-off watches from ongoing ones", () => {
    expect(looksOneOff("Let me know when the PS6 is back in stock")).toBe(true);
    expect(looksOneOff("Tell me when my PR gets merged")).toBe(true);
    expect(looksOneOff("Tell me whenever a new release is out")).toBe(false);
    expect(looksOneOff("Tell me when BTC drops below 50000")).toBe(false);
    expect(looksOneOff("Summarize the news")).toBe(false);
  });

  it.each([
    "Every morning go through my inbox and alert me if a client replies.",
    "Tell me when an order is ready.",
    "Ping me if anyone answers the survey.",
  ])("keeps a routine going after its first report when it can happen again: %s", (prompt) => {
    const routine = { name: "Inbox", prompt, createdAt: NOW, sourceThreadId: "t1", schedule: { type: "daily" } };
    expect(endsOnReport(routine)).toBe(false);
    expect(watchExpired(routine, NOW + 60 * DAY)).toBe(false);
  });

  it("ends a one-off watch made from a chat once it reports, and after 30 days", () => {
    const routine = { name: "iPad", prompt: "Tell me when the new iPad ships", createdAt: NOW, sourceThreadId: "t1", schedule: { type: "interval" } };
    expect(endsOnReport(routine)).toBe(true);
    expect(endsOnReport({ ...routine, sourceThreadId: undefined })).toBe(false);
    expect(watchExpired(routine, NOW + 29 * DAY)).toBe(false);
    expect(watchExpired(routine, NOW + 30 * DAY)).toBe(true);
  });

  it("finds the bot's routine that already checks the same thing", () => {
    const existing = [
      { id: "r1", name: "Digest", prompt: "Summarize  Hacker News!", botId: "b1", enabled: true },
      { id: "r2", name: "Price", prompt: "Watch the price", botId: "b1", enabled: false, probe: { kind: "price" as const, url: "https://shop.example/x" } },
    ];
    expect(duplicateOf(existing, "b1", {})).toBeNull();
    expect(duplicateOf(existing, "b2", { probe: { kind: "price", url: "https://shop.example/x" } })).toBeNull();
    expect(duplicateOf(existing, "b1", { probe: { kind: "page", url: "https://shop.example/x" } })).toBeNull();
    expect(duplicateOf(existing, "b1", { probe: { kind: "price", url: "https://shop.example/x" } })?.id).toBe("r2");
    expect(duplicateRefusal(existing[1]!)).toContain("trigger_id r2; it is paused");
  });
});

describe("one job is one automation", () => {
  const once = (at: number) => ({ type: "once" as const, at });
  const made = (id: string, name: string, prompt: string) =>
    ({ id, name, prompt, botId: "b1", enabled: true, schedule: once(NOW + DAY), nextRunAt: NOW + DAY as number | null, sourceThreadId: "t1" });
  const first = made("r1", "Cooked video tweet, trickle run 1", "Like 2 replies on the cooked video tweet. This is run 1 of 4.");
  const second = def({ name: "Cooked video tweet, trickle run 2", instructions: "Like 2 more replies.", schedule: once(NOW + 2 * DAY) });
  const pending = (id: string, name: string, when: number, prompt = `Remind them: ${name}.`) =>
    ({ ...made(id, name, prompt), schedule: once(when), nextRunAt: when });
  const WINDOW = NOW + 7 * DAY;

  it("finds the pending one-time routine a new run of the same series belongs to, by name or by steps", () => {
    expect(onceSiblingOf([first], "b1", "t1", second, NOW)?.id).toBe("r1");
    expect(onceSiblingOf([first], "b1", "t1", def({ name: "Likes, afternoon", instructions: "Like 2 replies on the cooked video tweet. This is run 3 of 4.", schedule: once(NOW + 2 * DAY) }), NOW)?.id).toBe("r1");
    expect(onceSiblingRefusal(first)).toContain("trigger_id r1");
  });

  it("refuses trickle runs 2 to 4 after run 1, from the same chat or from the chats earlier runs worked in", () => {
    const routines: Parameters<typeof repeatRefusal>[0] = [first];
    for (const [n, chat] of [[2, "t1"], [3, "run-chat-1"], [4, "run-chat-2"]] as const) {
      const refusal = repeatRefusal(routines, "b1", chat, def({ name: `Cooked video tweet, trickle run ${n}`, instructions: `Like 2 replies. This is run ${n} of 4.`, schedule: once(NOW + n * DAY) }), NOW);
      expect(refusal).toContain("Nothing new was set up");
      expect(refusal).toContain("trigger_id r1");
      expect(refusal).toContain('"type":"interval"');
    }
  });

  it("lets a different one-time job from the same chat through", () => {
    const mom = made("r2", "Call mom", "Remind them to call mom.");
    expect(onceSiblingOf([mom], "b1", "t1", def({ name: "Call dad", instructions: "Remind them to call dad.", schedule: once(NOW + 2 * DAY) }), NOW)).toBeNull();
  });

  it("leaves other jobs from other chats, other bots, repeating schedules and runs already done alone", () => {
    const mom = made("r2", "Call mom", "Remind them to call mom.");
    expect(onceSiblingOf([mom], "b1", "t2", def({ name: "Call dad", instructions: "Remind them to call dad.", schedule: once(NOW + 2 * DAY) }), NOW)).toBeNull();
    expect(onceSiblingOf([first], "b1", "t2", def({ name: "Weekly recap", instructions: "Sum up the week.", schedule: once(NOW + 2 * DAY) }), NOW)).toBeNull();
    expect(onceSiblingOf([first], "b2", "t1", second, NOW)).toBeNull();
    expect(onceSiblingOf([first], "b1", "t1", { ...second, schedule: { type: "daily", time: "09:00", weekdays: ALL } }, NOW)).toBeNull();
    expect(onceSiblingOf([{ ...first, nextRunAt: null, schedule: once(NOW - DAY) }], "b1", "t1", second, NOW)).toBeNull();
    expect(onceSiblingOf([{ ...first, enabled: false }], "b1", "t1", second, NOW)).toBeNull();
  });

  it(`lets a bot hold at most ${MAX_PENDING_ONCE} one-time routines waiting to run in the next ${PENDING_ONCE_DAYS} days, from any chats`, () => {
    const jobs = ["Call mom", "Pay rent", "Renew passport", "Book dentist", "Send invoice"].map((name, i) => ({ ...made(`j${i}`, name, `Remind them: ${name}.`), sourceThreadId: `c${i}` }));
    const next = def({ name: "Water plants", instructions: "Remind them to water the plants.", schedule: once(NOW + 3 * DAY) });
    expect(repeatRefusal(jobs.slice(0, 2), "b1", "c9", next, NOW)).toBeNull();
    const refusal = repeatRefusal(jobs, "b1", "c9", next, NOW);
    expect(PENDING_ONCE_DAYS).toBe(7);
    expect(refusal).toContain(`${MAX_PENDING_ONCE} one-time routines waiting to run in the next ${PENDING_ONCE_DAYS} days`);
    expect(refusal).toContain("trigger_id j4");
    expect(repeatRefusal(jobs, "b1", "c9", { ...next, schedule: { type: "daily", time: "09:00", weekdays: ALL } }, NOW)).toBeNull();
    expect(repeatRefusal(jobs, "b2", "c9", next, NOW)).toBeNull();
    expect(repeatRefusal(jobs.map((job) => ({ ...job, schedule: once(NOW - DAY), nextRunAt: null })), "b1", "c9", next, NOW)).toBeNull();
  });

  it(`leaves reminders due more than ${PENDING_ONCE_DAYS} days out out of that count`, () => {
    const far = ["Release date", "Renew insurance", "School starts", "Passport expires"].map((name, i) =>
      ({ ...made(`f${i}`, name, `Remind them: ${name}.`), schedule: once(NOW + (30 + i * 60) * DAY), nextRunAt: NOW + (30 + i * 60) * DAY as number | null, sourceThreadId: `c${i}` }));
    const today = { ...made("t0", "Call mom", "Remind them to call mom."), sourceThreadId: "c8" };
    const tomorrow = def({ name: "Water plants", instructions: "Remind them to water the plants.", schedule: once(NOW + DAY) });
    expect(repeatRefusal([...far, today], "b1", "c9", tomorrow, NOW)).toBeNull();
    const edge = { ...made("e0", "Book dentist", "Remind them to book the dentist."), schedule: once(NOW + PENDING_ONCE_DAYS * DAY), sourceThreadId: "c7" };
    const soon = ["Pay rent", "Send invoice", "Renew passport"].map((name, i) => ({ ...made(`s${i}`, name, `Remind them: ${name}.`), sourceThreadId: `d${i}` }));
    expect(repeatRefusal([...far, today, edge, ...soon], "b1", "c9", tomorrow, NOW)).toContain(`${MAX_PENDING_ONCE} one-time routines waiting to run in the next ${PENDING_ONCE_DAYS} days`);
  });

  it("still refuses a same-name one-time sibling that is months away", () => {
    const far = pending("r9", "Cooked video tweet, trickle run 1", NOW + 90 * DAY, "Like 2 replies on the cooked video tweet. This is run 1 of 4.");
    const next = def({ name: "Cooked video tweet, trickle run 2", instructions: "Like 2 more replies.", schedule: once(NOW + 91 * DAY) });
    expect(onceSiblingOf([far], "b1", "t1", next, NOW)?.id).toBe("r9");
    expect(repeatRefusal([far], "b1", "elsewhere", next, NOW)).toContain("trigger_id r9");
  });

  it("counts a one-time routine due in exactly 7 days, and not one due a millisecond later", () => {
    const four = ["Call mom", "Pay rent", "Book dentist", "Send invoice"].map((name, i) => pending(`n${i}`, name, NOW + (i + 1) * DAY));
    const onWindow = pending("edge", "Window edge", WINDOW);
    const justAfter = pending("later", "Just after", WINDOW + 1);
    const tomorrow = def({ name: "Water plants", instructions: "Remind them to water the plants.", schedule: once(NOW + 2 * DAY) });
    const refusal = repeatRefusal([...four, onWindow, justAfter], "b1", "c9", tomorrow, NOW);
    expect(refusal).toContain(`"${onWindow.name}" (trigger_id edge)`);
    expect(refusal).not.toContain("trigger_id later");
    expect(repeatRefusal([...four, justAfter], "b1", "c9", tomorrow, NOW)).toBeNull();
    const fiveNear = [...four, pending("n5", "Renew passport", NOW + 5 * DAY)];
    expect(repeatRefusal(fiveNear, "b1", "c9", def({ name: "Week out", instructions: "Remind them in a week.", schedule: once(WINDOW) }), NOW)).toContain("trigger_id n5");
  });

  it("does not refuse a new one-time routine due after 7 days when five near-term ones are already waiting", () => {
    const five = ["Call mom", "Pay rent", "Renew passport", "Book dentist", "Send invoice"].map((name, i) => pending(`n${i}`, name, NOW + (i + 1) * DAY));
    const beyond = def({ name: "Next spring", instructions: "Remind them next spring.", schedule: once(NOW + 200 * DAY) });
    const justAfter = def({ name: "Just past the window", instructions: "Remind them just past the window.", schedule: once(WINDOW + 1) });
    expect(repeatRefusal(five, "b1", "c9", beyond, NOW)).toBeNull();
    expect(repeatRefusal(five, "b1", "c9", justAfter, NOW)).toBeNull();
  });
});
