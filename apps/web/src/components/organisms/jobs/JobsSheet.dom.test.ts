// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { JobRef } from "@/state/server-data/known-jobs";
import { initialState, StoreContext, type Bot } from "@/state/store";
import { control, onScreen, press, says, settled, until } from "@/components/organisms/skills/testing/skills-screen";
import { approvedJobs, everyKindOfStep, manyJobs, onTwoSystems, stoppedAtStep, withSteps } from "../../../../../../scripts/testing/fixtures/known-jobs";
import { JobsSheet } from "./JobsSheet";

const nova = { id: "nova", name: "Nova", color: "blue", tasks: [], messages: [] } as unknown as Bot;
let jobs: KnownJob[], asked: string[], refused: string | undefined, held: Promise<void> | undefined, root: Root;

beforeEach(() => {
  jobs = approvedJobs();
  asked = [];
  refused = undefined;
  held = undefined;
  forgetAnswers();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://app"), method = init?.method ?? "GET";
    asked.push(`${method} ${pathname}`);
    const [, id] = /^\/api\/bots\/nova\/known-jobs\/?(.*)$/.exec(pathname) ?? [];
    if (refused) return Response.json({ error: refused }, { status: 409 });
    if (method === "DELETE") await held;
    if (method === "DELETE") jobs = jobs.filter((job) => job.id !== id);
    return Response.json(method === "DELETE" ? { ok: true } : { jobs });
  });
  const screen = document.createElement("div");
  document.body.append(screen);
  root = createRoot(screen);
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const show = (only?: JobRef, onClose = () => {}) => flushSync(() => root.render(
  createElement(StoreContext, { value: { state: { ...initialState, bots: [nova] }, dispatch: () => {} } as never },
    createElement(JobsSheet, { bot: nova, only, onClose })),
));
const changedElsewhere = (next: KnownJob[]) => { jobs = next; publishLiveFrame({ kind: "list.changed", list: "known-jobs" }); };
const namesInOrder = () => approvedJobs().map(({ title }) => title).filter((title) => onScreen().includes(title)).sort((a, b) => onScreen().indexOf(a) - onScreen().indexOf(b));

it("the list says what was done where, and whether a routine can run it", async () => {
  show();
  await says("4 jobs");
  for (const text of ["Start a game with an account", "Game house on Studio PC", "Harbor Phones website", "Ready for routines", "Done once", "Today", "Yesterday"]) expect(onScreen()).toContain(text);
});

it("a page opened a second time shows the jobs at once and asks nothing", async () => {
  show();
  await says("4 jobs");
  await settled();
  const before = asked.length;
  flushSync(() => root.render(null));
  show();
  expect(onScreen()).toContain("4 jobs");
  await settled();
  expect(asked.slice(before)).toEqual([]);
});

it("a job used elsewhere shows its new day and stays in its place, a new one comes last", async () => {
  show();
  await says("4 jobs");
  const [first, second, third, fourth] = approvedJobs();
  const learned = { ...second!, id: "new", title: "Book a table" };
  changedElsewhere([first!, second!, third!, { ...fourth!, usedAt: Date.now() }, learned]);
  await says("5 jobs");
  expect(namesInOrder()).toEqual(approvedJobs().map(({ title }) => title));
  expect(onScreen().indexOf("Book a table")).toBeGreaterThan(onScreen().indexOf(fourth!.title));
});

it("one job shows where it worked, how long it takes and its steps, and leaves after a yes", async () => {
  show();
  await press(/^Start a game/);
  for (const text of ["Studio PC (Windows)", "About 8 seconds", "The first time took 27 seconds.", "A routine runs this job without AI.", "Open Game house", "Press the picture at the top right", "Press the account you name"]) await says(text);
  await press("Delete this job");
  await says("Delete “Start a game with an account”?");
  await press("Delete job");
  await says("3 jobs");
  expect(onScreen()).not.toContain("Nova no longer knows this job.");
  await until(() => !onScreen().includes("Start a game with an account"));
  expect(jobs.map(({ id }) => id)).not.toContain("start-game");
});

it("a job that could not be deleted stays, says why and leaves on another try", async () => {
  show();
  await press(/^Close a ticket/);
  await until(() => control("Delete this job"));
  refused = "Nova is busy right now.";
  await press("Delete this job");
  await press("Delete job");
  await says("Couldn't delete this job.");
  await says("Nova is busy right now.");
  expect(onScreen()).toContain("deskwell.example");
  refused = undefined;
  await press("Try again");
  await says("3 jobs");
});

it("a slow delete leaves the job opened in the meantime on screen", async () => {
  let release = () => {};
  held = new Promise((done) => { release = done; });
  show();
  await press(/^Start a game/);
  await press("Delete this job");
  await press("Delete job");
  await press("Back");
  await press(/^Close a ticket/);
  await says("deskwell.example");
  release();
  await until(() => jobs.length === 3);
  await settled();
  expect(onScreen()).toContain("deskwell.example");
});

it("an open job that could not be refreshed keeps its steps and offers another try", async () => {
  show();
  await press(/^Close a ticket/);
  await says("deskwell.example");
  refused = "No";
  publishLiveFrame({ kind: "list.changed", list: "known-jobs" });
  await until(() => control("Couldn't refresh. Try again"));
  expect(onScreen()).toContain("deskwell.example");
});

it("a job deleted elsewhere while it is open says so", async () => {
  show();
  await press(/^Close a ticket/);
  await until(() => control("Delete this job"));
  changedElsewhere(approvedJobs().filter(({ id }) => id !== "close-ticket"));
  await says("Nova no longer knows this job.");
  expect(control("Delete this job")).toBeUndefined();
});

it("a chat line opens its job, and says when that job is gone", async () => {
  show({ id: "last-invoice", name: "Download last month's invoice" });
  await says("brightbill.example");
  await says("Studio PC (Windows)");
  flushSync(() => root.render(null));
  show({ id: "gone", name: "Order more paper" });
  await says("Nova no longer knows this job.");
  expect(onScreen()).toContain("Order more paper");
});

it("a job opened from the chat closes the page once it is deleted, without the list in between", async () => {
  const onClose = vi.fn();
  show({ id: "last-invoice", name: "Download last month's invoice" }, onClose);
  await press("Delete this job");
  await press("Delete job");
  await until(() => onClose.mock.calls.length === 1);
  expect(onScreen()).not.toContain("3 jobs");
});

it("a job learned on two systems shows each one's own steps, and is only called ready where it is", async () => {
  jobs = [onTwoSystems(jobs[0]!)];
  show();
  await says("Ready on 1 of 2");
  await says("Game house on 2 computers");
  await press(/^Start a game/);
  await says("Press Switch account");
  for (const text of ["Studio PC (Windows)", "Travel laptop (Mac)", "without AI on Studio PC", "On Travel laptop"]) expect(onScreen()).toContain(text);
  await press("Mac");
  await says("Press the Return key");
  expect(onScreen()).not.toContain("Press Switch account");
});

it("a job whose steps stopped the last time says so in the list, on top of its page and at the step", async () => {
  jobs = [stoppedAtStep(jobs[0]!, 3)];
  show();
  await says("Stopped last time");
  await press(/^Start a game/);
  await says("Press Switch accountStopped here last time");
  expect(onScreen()).toContain("It stopped at step 3 last time. A routine runs this job without AI. If it stops again, the AI takes over.Stopped last time");
  expect(onScreen()).not.toContain("Ready for routines");
});

it("every step reads as a sentence, and says when a part of it changes each time", async () => {
  jobs = [withSteps(jobs[2]!, everyKindOfStep)];
  show();
  await press(/^Close a ticket/);
  await says("Open deskwell.example");
  const sentences = [
    "Open deskwell.example/ticketsChanges each time", "Wait until “Ticket the number you name” shows", "Press Close (near the customer you name)",
    "Press the button right of Library", "Press the link left of the customer you name", "Press the checkbox near Rent", "Press the picture in the middle", "Press the spot in Deskwell",
    "Type what the screen shows after “Time spent” in “Hours”", "Type the note you name in the field right of Note", "Clear Search", "Clear the field at the bottom left",
    "Choose “Solved” in “Status”", "Choose “Billing” in the list near Team",
    "Press the Enter key", "Scroll down", "Scroll up", "Read the line with “Total”", "Read the page", "Go back", "Go forward", "Reload the page",
  ];
  for (const sentence of sentences) expect(onScreen()).toContain(sentence);
});

it("thirty jobs are all in the list", async () => {
  jobs = manyJobs(34);
  show();
  await says("34 jobs");
  await says("Close a ticket 31");
});

it("without a job the page says where they will show up", async () => {
  jobs = [];
  show();
  await says("Jobs Nova does on websites and in programs show up here");
});

it("jobs that could not be read come after Try again", async () => {
  refused = "No";
  show();
  await says("Couldn't load the jobs.");
  refused = undefined;
  await press("Try again");
  await says("4 jobs");
});
