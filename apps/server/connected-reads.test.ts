import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import type { DoorBot } from "./app-door/door.ts";
import { calendarsFromData, eventsFromData, messageFromData, messageIdsFromData, profileFromData, threadFromData } from "./connected-reads.ts";
import { account } from "./testing/fake-app-door.ts";
import { CALENDAR, GMAIL, googleReads } from "./testing/fake-google.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./testing/fixtures/${name}.json`, import.meta.url), "utf8"));
const mail = (id: string, at: number) => ({ id, threadId: `t-${id}`, at, from: "Ada <Ada@example.test>", subject: `Subject ${id}`, snippet: "Can&#39;t wait &amp; see" });
const everything = { since: 0, seen: new Set<string>(), limit: 20 };

describe("reading Google's answers", () => {
  it("reads events, skipping resources and id-less entries, with https join links only", () => {
    const events = eventsFromData(fixture("google-calendar-events"), { id: "primary", owned: true });
    expect(events.map((event) => [event.id, event.status])).toEqual([["demo-1", "confirmed"], ["weekly-2_20261017", "confirmed"], ["holiday", "confirmed"], ["gone", "cancelled"]]);
    expect(events[0]).toMatchObject({ title: "Supatako demo with Jake", joinUrl: "https://meet.google.com/abc-defg-hij", ownedCalendar: true });
    expect(events[0]!.attendees.map((one) => one.email)).toEqual(["me@example.test", "jake@pin.example"]);
    expect(events[1]).toMatchObject({ seriesId: "weekly-2", selfDeclined: true, joinUrl: "https://zoom.us/j/1" });
    expect(events[2]).toMatchObject({ allDay: true });
    const [unsafe] = eventsFromData({ items: [{ id: "e", start: { date: "2026-10-17" }, hangoutLink: "http://meet.example/1", location: "javascript:alert(1)" }] }, { id: "primary", owned: true });
    expect(unsafe!.joinUrl).toBeUndefined();
  });

  it("reads message lists, messages, threads, profiles and the calendar list", () => {
    expect(messageIdsFromData(fixture("google-gmail-list"))).toEqual({ ids: ["m-2", "m-1"], more: true });
    expect(messageFromData(fixture("google-gmail-message"))).toEqual({
      id: "m-1", threadId: "t-1", at: 1792548000000, from: "Ada <ada@pin.example>", subject: "Q3 numbers", preview: "Can you send Ada's Q3 numbers <today>?",
    });
    expect(threadFromData(fixture("google-gmail-thread"))).toEqual([{ id: "m-1", at: 1792548000000, from: "ada@pin.example" }, { id: "m-2", at: 1792551600000, from: "omkar@example.test" }]);
    expect(profileFromData(fixture("google-gmail-profile"))).toBe("admin@example.test");
    expect(calendarsFromData(fixture("google-calendar-list")).filter((calendar) => calendar.read).map((calendar) => calendar.id))
      .toEqual(["admin@example.test", "team@group.calendar.google.com", "ada@example.test"]);
  });

  it("an answer of another shape is an error, never an empty list", () => {
    expect(messageIdsFromData({ resultSizeEstimate: 0 })).toEqual({ ids: [], more: false });
    expect(() => messageIdsFromData({ items: [] })).toThrow("no message list");
    expect(() => messageIdsFromData({ messages: "none", resultSizeEstimate: 0 })).toThrow("no message list");
    expect(() => messageIdsFromData({ messages: [{ subject: "no id" }] })).toThrow("none of the Gmail messages could be read");
    expect(() => messageFromData({ id: "m-1" })).toThrow("could not be read");
    expect(() => threadFromData({ id: "t-1" })).toThrow("no message list");
    expect(() => eventsFromData({ messages: [] }, { id: "primary", owned: true })).toThrow("no event list");
    expect(() => calendarsFromData({})).toThrow("no calendar list");
  });

  it("an answer cut off for its size fails the read", async () => {
    const { reads } = googleReads({ answer: async () => ({ ok: true, output: { truncated: true, size: 2_000_000, start: "{\"body\":" }, files: [] }) });
    await expect((await reads.open("b1")).newMail(everything)).rejects.toMatchObject({ app: "gmail", why: "failed" });
  });
});

describe("a check's reads", () => {
  it("read only the newest mail not seen yet, and count the rest", async () => {
    const { reads, google } = googleReads();
    google.mails = [mail("old", 1_000), mail("seen", 5_000), mail("a", 3_000), mail("b", 4_000), mail("c", 6_000)];
    const found = await (await reads.open("b1")).newMail({ since: 2_000, seen: new Set(["seen"]), limit: 2 });
    expect(found.emails.map((email) => [email.id, email.from, email.preview])).toEqual([["c", "Ada <Ada@example.test>", "Can't wait & see"], ["b", "Ada <Ada@example.test>", "Can't wait & see"]]);
    expect(found).toMatchObject({ unreadBeyondLimit: 1, listTruncated: false });
    expect(google.asked).toHaveLength(3);
  });

  it("read each calendar the person shows, with its id kept to its own place in the path", async () => {
    const { reads, google } = googleReads();
    const shared = "team/../#1?x@group.calendar.google.com";
    google.calendars.push({ id: shared, summary: "Team", accessRole: "reader", selected: true }, { id: "off", summary: "Off", accessRole: "owner" });
    const event = (id: string) => ({ id, summary: id, start: { dateTime: "2026-10-17T17:00:00Z" }, end: { dateTime: "2026-10-17T17:30:00Z" } });
    google.events = { [google.address]: [event("mine")], [shared]: [event("theirs")], off: [event("hidden")] };
    const events = await (await reads.open("b1")).events(0, 1_000);
    expect(events.map((one) => [one.id, one.ownedCalendar])).toEqual([["mine", true], ["theirs", false]]);
  });

  it("a message or thread that is gone is null; any other failure is an error", async () => {
    const { reads, google } = googleReads();
    const session = await reads.open("b1");
    expect([await session.message("nope"), await session.thread("nope")]).toEqual([null, null]);
    google.down.gmail = 500;
    await expect(session.message("nope")).rejects.toMatchObject({ why: "failed" });
  });

  it("take the mailbox's address from the account, or else ask Gmail", async () => {
    const named = googleReads();
    expect(await (await named.reads.open("b1")).address()).toBe("me@example.test");
    expect(named.google.asked).toEqual([]);
    const unnamed = googleReads({ accounts: [account("gmail-1", "gmail")] });
    expect(await (await unnamed.reads.open("b1")).address()).toBe("me@example.test");
  });

  it("share one time limit", async () => {
    const { reads } = googleReads({ limitMs: 20, answer: ({ signal }) => new Promise((resolve) => {
      const stop = () => resolve({ ok: false, why: "unknown", message: "The action was stopped." });
      if (signal!.aborted) stop();
      else signal!.addEventListener("abort", stop);
    }) });
    const session = await reads.open("b1");
    await expect(session.newMail(everything)).rejects.toMatchObject({ why: "failed", message: "the check ran out of time" });
    await expect(session.events(0, 1)).rejects.toThrow("the check ran out of time");
  });
});

describe("what a bot's limits leave to read", () => {
  const allowed = async (bot: Partial<DoorBot>) => {
    const setup = googleReads({ bot: () => bot });
    return { ...setup, session: await setup.reads.open("b1") };
  };

  it.each([
    ["apps off", { composio: false }],
    ["other apps only", { connectorScopes: { apps: { slack: "write" as const } } }],
    ["other actions only", { connectorTools: { gmail: { tools: ["gmail_get_profile", "gmail_create_draft"] }, googlecalendar: { tools: ["google_calendar_list_calendars"] } } }],
  ])("nothing with %s", async (_name, bot) => {
    const { session, google } = await allowed(bot);
    expect(session.apps).toEqual({ gmail: "not-allowed", googlecalendar: "not-allowed" });
    await expect(session.newMail(everything)).rejects.toThrow();
    await expect(session.events(0, 1)).rejects.toThrow();
    expect(google.asked).toEqual([]);
  });

  it("Gmail: a bot that may only search reads mail, and never a whole thread", async () => {
    const { session, google } = await allowed({ connectorTools: { gmail: { tools: ["gmail_search_email"] } } });
    google.mails = [mail("a", 1_000)];
    expect((await session.newMail(everything)).emails).toHaveLength(1);
    const before = google.asked.length;
    await expect(session.thread("t-a")).rejects.toThrow();
    expect(google.asked).toHaveLength(before);
    expect(session.apps.googlecalendar).toBe("not-allowed");
  });

  it("Google Calendar: a bot that may only list events reads the main calendar, and never the list of calendars", async () => {
    const { session, google } = await allowed({ connectorTools: { googlecalendar: { tools: ["google_calendar_list_events"] } } });
    google.calendars.push({ id: "primary", accessRole: "owner" });
    expect(await session.events(0, 1)).toEqual([]);
    expect(google.asked.map((path) => path.split("?")[0])).toEqual(["/calendars/primary/events"]);
  });

  it("read access to an app is enough", async () => {
    const { session } = await allowed({ connectorScopes: { apps: { gmail: "read", googlecalendar: "read" } } });
    expect(session.apps).toEqual({ gmail: "ready", googlecalendar: "ready" });
    expect(await session.newMail(everything)).toEqual({ emails: [], unreadBeyondLimit: 0, listTruncated: false });
  });
});

describe("which account is read", () => {
  const work = account("gmail-2", "gmail", { identity: "me@work.test" });
  const address = async (setup: ReturnType<typeof googleReads>) => (await setup.reads.open("b1")).address();

  it("the bot's own pick, else the default, else the only one", async () => {
    const setup = googleReads({ accounts: [GMAIL, work] });
    setup.state.choices = { defaults: { gmail: "gmail-1" }, bots: { b1: { gmail: "gmail-2" } } };
    expect(await address(setup)).toBe("me@work.test");
    setup.state.choices = { defaults: { gmail: "gmail-1" }, bots: {} };
    expect(await address(setup)).toBe("me@example.test");
    setup.state.choices = { defaults: {}, bots: {} };
    setup.setAccounts([work]);
    expect(await address(setup)).toBe("me@work.test");
  });

  it("never a guess: several without a pick, or a pick that is gone, ask the person", async () => {
    const setup = googleReads({ accounts: [GMAIL, work] });
    expect((await setup.reads.open("b1")).apps).toEqual({ gmail: "pick-account", googlecalendar: "not-connected" });
    setup.state.choices = { defaults: { gmail: "gmail-1" }, bots: { b1: { gmail: "gone" } } };
    expect((await setup.reads.open("b1")).apps.gmail).toBe("pick-account");
    expect(setup.google.asked).toEqual([]);
  });

  it("none for an app the bot uses through the person's own server", async () => {
    const setup = googleReads({ choices: { defaults: { gmail: "mcp-mine" }, bots: {} } });
    expect((await setup.reads.open("b1")).apps).toEqual({ gmail: "not-connected", googlecalendar: "ready" });
  });

  it("an ended sign-in and a Home that is offline are told apart, before a read and during one", async () => {
    const setup = googleReads();
    const session = await setup.reads.open("b1");
    setup.google.down.gmail = 401;
    await expect(session.newMail(everything)).rejects.toMatchObject({ why: "signed-out" });
    setup.state.homeOffline = true;
    await expect(session.events(0, 1)).rejects.toMatchObject({ why: "home-offline" });
    expect((await setup.reads.open("b1")).apps).toEqual({ gmail: "home-offline", googlecalendar: "home-offline" });
    await expect(setup.reads.anyConnected()).rejects.toThrow();
    setup.state.homeOffline = false;
    setup.setAccounts([{ ...GMAIL, needsReconnect: true }, CALENDAR]);
    expect((await setup.reads.open("b1")).apps).toEqual({ gmail: "signed-out", googlecalendar: "ready" });
  });

  it("Gmail or Google Calendar counts as connected, another app doesn't", async () => {
    const setup = googleReads({ accounts: [account("slack-1", "slack")] });
    expect(await setup.reads.anyConnected()).toBe(false);
    setup.setAccounts([CALENDAR]);
    expect(await setup.reads.anyConnected()).toBe(true);
  });
});
