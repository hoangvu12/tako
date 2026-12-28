import { expect, it, vi } from "vite-plus/test";

import { AppReadError } from "../app-door/door.ts";
import { CALENDAR, GMAIL, googleReads } from "../testing/fake-google.ts";
import { account } from "../testing/fake-app-door.ts";
import type { ToDoItem } from "../../../packages/shared/to-do.ts";
import { createNews, type NewsDeps } from "./news.ts";

const NOW = Date.parse("2026-12-26T08:00:00Z"), HOUR = 3_600_000, SINCE = NOW - 5 * HOUR;
const seen = { since: SINCE, unansweredSince: {}, apps: {}, wokenPromiseKeys: [], knownApps: ["gmail", "googlecalendar", "email", "todo", "broken"] };

const toDo = (id: string, name: string, due?: string): ToDoItem => ({ id, name, line: "", nextStep: "", notes: "", waitsFor: null, state: "to-do", canActNow: true, heldUpBy: [], ...(due ? { due } : {}), addedAt: 1, changedAt: 1 });
function world(change: Partial<NewsDeps> = {}) {
  const { reads, google } = googleReads();
  const news = createNews({
    chats: () => [], toDo: () => [], localTime: (at) => new Date(at).toISOString().slice(0, 16), reads, choices: () => ({ defaults: {}, bots: {} }),
    accounts: async () => [GMAIL, CALENDAR],
    read: async ({ app, get }) => { const { status, body } = google.get(app, get!); if (status !== 200) throw new AppReadError("failed", "down"); return { body }; },
    events: () => [], eventInput: async () => ({}), runEvent: async () => { throw new Error("no such event"); }, appName: (app) => app.toUpperCase(), mailboxes: () => [],
    ...change,
  });
  return { news, google };
}

it("counts only what came after the last look: a line to a bot, a mail, a changed meeting and a mail in Tako's own Email", async () => {
  const mail = (from: string, at: number) => ({ uid: 1, from, to: [], subject: "", date: new Date(at).toISOString(), unread: true, flagged: false });
  const { news, google } = world({
    chats: () => [{ botId: "planner", name: "Planner", at: NOW - HOUR }, { botId: "ledger", name: "Ledger", at: SINCE - HOUR }],
    mailboxes: () => [{ address: "box@example.test", newest: async () => [mail("Kim <kim@example.test>", NOW - 2 * HOUR), mail("Old <old@example.test>", SINCE - HOUR)] }],
  });
  google.mails = [{ id: "m1", threadId: "t1", at: NOW - HOUR, from: "Ada <ada@example.test>", subject: "Numbers", snippet: "" }];
  google.calendars = [{ id: "primary", primary: true }];
  google.events.primary = [
    { id: "e1", updated: new Date(NOW - 3 * HOUR).toISOString(), organizer: { displayName: "Lin" } },
    { id: "e2", updated: new Date(SINCE - HOUR).toISOString(), organizer: { displayName: "Bo" } },
  ];
  const found = await news.since("tako", seen, NOW, NOW + 5 * HOUR);
  expect(found.wokeBy).toEqual([
    { kind: "chat", botId: "planner", name: "Planner", at: NOW - HOUR },
    { kind: "app", app: "gmail", name: "Gmail", from: "Ada <ada@example.test>", at: NOW - HOUR },
    { kind: "app", app: "googlecalendar", name: "Google Calendar", from: "Lin", at: NOW - 3 * HOUR },
    { kind: "app", app: "email", name: "Email", from: "Kim <kim@example.test>", at: NOW - 2 * HOUR },
  ]);
  expect((await news.since("tako", { ...found.seen, since: NOW }, NOW + HOUR, NOW + HOUR + 5 * HOUR)).wokeBy).toEqual([]);
});

it("keeps what came in while an app or a mailbox did not answer for the next look, and still hears the others", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  let away = true;
  const { news, google } = world({
    mailboxes: () => [
      { address: "broken@example.test", newest: async () => { throw new Error("no connection"); } },
      { address: "works@example.test", newest: async () => [{ uid: 1, from: "Kim <kim@example.test>", to: [], subject: "", date: new Date(NOW - HOUR).toISOString(), unread: true, flagged: false }] },
    ],
    accounts: async () => { if (away) throw new Error("not read yet"); return [GMAIL, CALENDAR, account("todo-1", "todo")]; },
    events: () => [{ name: "new_task", label: "", about: "", way: "check" }],
    runEvent: async (_bot, _ask, { step }) => ({ ok: true, items: step === "read" ? ["task"] : [], memory: { read: 1 }, account: "todo-1" }),
  });
  google.mails = [{ id: "m1", threadId: "t1", at: NOW - HOUR, from: "Ada <ada@example.test>", subject: "Numbers", snippet: "" }];
  google.down.gmail = 503;
  const first = await news.since("tako", { ...seen, apps: { "todo/new_task": { read: 0 } } }, NOW, NOW + 5 * HOUR);
  expect(first.wokeBy).toEqual([{ kind: "app", app: "email", name: "Email", from: "Kim <kim@example.test>", at: NOW - HOUR }]);
  google.down = {};
  away = false;
  const second = await news.since("tako", first.seen, NOW + HOUR, NOW + HOUR + 5 * HOUR);
  expect(second.wokeBy).toEqual([
    { kind: "app", app: "gmail", name: "Gmail", from: "Ada <ada@example.test>", at: NOW - HOUR },
    { kind: "app", app: "todo", name: "TODO", at: NOW + HOUR },
  ]);
});

it("wakes once for a promise whose day has come", async () => {
  const { news } = world({ toDo: () => [toDo("a", "Send Asha the deck", "2026-12-26"), toDo("b", "Call Bo", "2026-12-27"), { ...toDo("c", "Paid", "2026-12-20"), state: "done" }, toDo("d", "Someday")] });
  const first = await news.since("tako", seen, NOW, NOW + 5 * HOUR);
  expect(first.wokeBy).toEqual([{ kind: "promise", text: "Send Asha the deck", due: "2026-12-26" }]);
  expect((await news.since("tako", first.seen, NOW + HOUR, NOW + HOUR + 5 * HOUR)).wokeBy).toEqual([]);
});

it("asks any other connected app from its own starting point, leaves out events that need a choice, and goes on when one app fails", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const tasks: string[] = ["old task"], asked = new Set<string>();
  const { news } = world({
    accounts: async () => [account("todo-1", "todo"), account("broken-1", "broken")],
    events: (app) => [{ name: "new_task", label: "", about: "", way: "check" }, { name: "in_project", label: "", about: "", way: "check" }, { name: "told", label: "", about: "", way: "push" }].map((event) => ({ ...event, name: `${app}_${event.name}`, way: event.way as "check" })),
    eventInput: async (_app, name) => (name.endsWith("in_project") ? { required: ["project"] } : {}),
    runEvent: async (_bot, { app, name }, { step, memory }) => {
      asked.add(name);
      if (app === "broken") throw new AppReadError("failed", "down");
      const items = step === "start" ? [] : tasks.slice(Number(memory.read));
      return { ok: true, items, memory: { read: tasks.length }, account: "todo-1" };
    },
  });
  const apps = await news.startingPoints("tako", SINCE);
  const quiet = await news.since("tako", { ...seen, apps }, NOW, NOW + 5 * HOUR);
  expect(quiet.wokeBy).toEqual([]);
  tasks.push("new task");
  const woken = await news.since("tako", quiet.seen, NOW + HOUR, NOW + HOUR + 5 * HOUR);
  expect(woken.wokeBy).toEqual([{ kind: "app", app: "todo", name: "TODO", at: NOW + HOUR }]);
  expect((await news.since("tako", woken.seen, NOW + 2 * HOUR, NOW + 2 * HOUR + 5 * HOUR)).wokeBy).toEqual([]);
  expect([...asked].sort()).toEqual(["broken_new_task", "todo_new_task"]);
});

it("wakes for an item whose time to check again came, and once more for one still open a week past its date", async () => {
  const checked = { ...toDo("a", "Ask the shop again"), checkAgain: "2026-12-26T09:00" }, late = toDo("b", "Return the desk", "2026-12-20");
  const { news } = world({ toDo: () => [checked, late] });
  const first = await news.since("tako", seen, NOW, NOW + 5 * HOUR);
  expect(first.wokeBy).toEqual([{ kind: "promise", text: "Return the desk", due: "2026-12-20" }]);
  const second = await news.since("tako", first.seen, NOW + HOUR, NOW + 5 * HOUR);
  expect(second.wokeBy).toEqual([{ kind: "promise", text: "Ask the shop again", due: "2026-12-26", checkAgain: "2026-12-26T09:00" }]);
  expect((await news.since("tako", second.seen, NOW + 2 * HOUR, NOW + 5 * HOUR)).wokeBy).toEqual([]);
  expect((await news.since("tako", second.seen, NOW + 26 * HOUR, NOW + 30 * HOUR)).wokeBy).toEqual([{ kind: "promise", text: "Return the desk", due: "2026-12-20" }]);
});

it("wakes for a meeting that starts before the next look or ended since the last one, not for a declined or a lonely one", async () => {
  const { news, google } = world();
  const event = (summary: string, start: number, more = {}) => ({ summary, start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(start + HOUR).toISOString() }, attendees: [{ self: true, responseStatus: "accepted" }, { responseStatus: "accepted" }], ...more });
  google.calendars = [{ id: "primary", primary: true }];
  google.events.primary = [
    event("Budget", NOW + 2 * HOUR), event("Review", NOW - 3 * HOUR), event("Tomorrow", NOW + 20 * HOUR), event("Long over", NOW - 9 * HOUR), event("Now", NOW - HOUR / 2),
    event("Turned down", NOW + HOUR, { attendees: [{ self: true, responseStatus: "declined" }, {}] }), event("Lunch alone", NOW + HOUR, { attendees: undefined }), event("Focus", NOW + HOUR, { eventType: "focusTime" }),
    event("Dentist", NOW + 4 * HOUR, { attendees: undefined, location: "Main Street 1" }),
  ];
  const { wokeBy } = await news.since("tako", seen, NOW, NOW + 5 * HOUR);
  expect(wokeBy.map((wake) => (wake.kind === "app" ? [wake.meeting?.title, wake.meeting?.when, wake.at] : wake))).toEqual([["Budget", "soon", NOW + 2 * HOUR], ["Review", "over", NOW - 2 * HOUR], ["Dentist", "soon", NOW + 4 * HOUR]]);
});

it("names an app that was connected since, once", async () => {
  const { news } = world({ accounts: async () => [GMAIL, CALENDAR, account("todo-1", "todo")] });
  const first = await news.since("tako", { ...seen, knownApps: ["gmail", "googlecalendar"] }, NOW, NOW + HOUR);
  expect(first).toMatchObject({ newApps: ["TODO"], wokeBy: [{ kind: "app", app: "todo", name: "TODO", at: NOW }] });
  expect(await news.since("tako", first.seen, NOW + HOUR, NOW + 2 * HOUR)).toMatchObject({ newApps: [], wokeBy: [] });
});
