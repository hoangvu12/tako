import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

type Entry = { key: string; match: string[]; repeat?: boolean; [field: string]: unknown };
type Turn = { botId: string; threadId: string; planKey?: string; unplanned?: boolean; prompt?: unknown; reads?: string[] };
type Task = { threadId: string; title: string; openedBy?: { delegationId?: string }; busy?: boolean };

let linked: LinkedServers;
let server: LinkedServer;
let away: LinkedServer;
let scratch: string;
let desk: { id: string; threadId: string };
let press: { id: string; threadId: string };

const gate = (name: string) => join(scratch, name);
const open = (name: string) => writeFileSync(gate(name), "");
const dusk = (...args: string[]) => runControlDusk([...args, "--url", server.url]) as Promise<any>;
const turnsOn = ({ planPath }: LinkedServer): Turn[] => existsSync(`${planPath}.evidence.jsonl`)
  ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
const turns = () => turnsOn(server);
const ran = (key: string) => turns().filter((turn) => turn.planKey === key).length;
const prompt = (key: string) => JSON.stringify(turns().findLast((turn) => turn.planKey === key)?.prompt);
const subagents = async (): Promise<Task[]> => ((await (await fetch(`${server.url}/api/bots?messages=0`)).json()) as { bots: Array<{ id: string; tasks: Task[] }> }).bots.find((bot) => bot.id === press.id)!.tasks;
const start = (title: string, message: string, device?: string) => ({ tool: "start_thread", arguments: { title, message, ...(device ? { device } : {}) } });
const ask = (...messages: string[]) => messages.map((message) => ({ arguments: { bot_ids: [press.id], title: message.split(":")[0]!, message } }));
const answers = () => turns().filter((turn) => turn.planKey === "desk-read").flatMap((turn) => turn.reads ?? [])
  .flatMap((read) => /What @Press said: (".*")/.exec(read)?.slice(1).map((words) => JSON.parse(words) as string) ?? []);

/** `desk`: the turn that asks. `script`: what the asked bot does, in its own turns and those of its subagents. */
async function plan(steps: unknown[], script: Entry[]): Promise<void> {
  for (const one of linked.servers) {
    writeFileSync(one.planPath, JSON.stringify({
      [desk.id]: { script: [{ key: "desk", match: ["Please have it made"], steps, reply: "Asked." }, { key: "desk-read", match: ["finished job"], repeat: true, reply: "Read it." }] },
      [press.id]: { script },
    }));
    rmSync(`${one.planPath}.evidence.jsonl`, { force: true });
  }
  await dusk("send", "--bot", desk.id, "--task", desk.threadId, "--text", "Please have it made");
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "dusk-job-subagents-"));
  linked = await launchLinkedServers(["desktop-d", "server-a"], { scripted: true });
  [server, away] = linked.servers as [LinkedServer, LinkedServer];
  [desk, press] = await Promise.all(["Desk", "Press"].map(async (name) => { const { bot } = await dusk("new-bot", "--name", name); return { id: bot.id, threadId: bot.activeTaskId }; })) as [typeof desk, typeof press];
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}, 60_000);

it("answers with the subagent's result, not with the turn that started it, when the subagent finishes first", async () => {
  await plan(ask("QUICK: print the page"), [
    { key: "opens", match: ["QUICK: print the page"], steps: [start("Quick page", "QUICK-PART: make it")], gateFile: gate("quick"), reply: "I've started a subagent." },
    { key: "part", match: ["QUICK-PART"], reply: "The page is at page.html." },
    { key: "answers", match: ["#Quick page finished"], reply: "Here is your page: page.html." },
  ]);
  await expect.poll(() => ran("part"), { timeout: 60_000 }).toBe(1);
  const page = (await subagents()).find((task) => task.title === "Quick page")!;
  await dusk("wait", "--bot", press.id, "--task", page.threadId, "--timeout", "60");
  open("quick");

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["Here is your page: page.html."]);
  expect(prompt("answers")).toContain("The page is at page.html.");
  expect(page.openedBy?.delegationId).toBeTruthy();
  await dusk("wait", "--bot", desk.id, "--task", desk.threadId, "--timeout", "60");
  expect(ran("desk-read")).toBe(1);
  expect(turns().filter((turn) => turn.unplanned)).toEqual([]);
}, 180_000);

it("waits for the subagent of a subagent, whose result goes to the one that opened it", async () => {
  await plan(ask("DEEP: print the book"), [
    { key: "opens", match: ["DEEP: print the book"], steps: [start("Book", "DEEP-BOOK: make it")], reply: "I've started a subagent." },
    { key: "book", match: ["DEEP-BOOK"], steps: [start("Cover", "DEEP-COVER: draw it")], reply: "I've started the cover." },
    { key: "cover", match: ["DEEP-COVER"], gateFile: gate("cover"), reply: "The cover is blue." },
    { key: "book-done", match: ["#Cover finished"], reply: "The book is bound in blue." },
    { key: "answers", match: ["#Book finished"], reply: "Your book is bound." },
  ]);
  await expect.poll(() => ran("book"), { timeout: 60_000 }).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(ran("answers")).toBe(0);
  open("cover");

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["Your book is bound."]);
  expect(prompt("answers")).toContain("The book is bound in blue.");
  expect(prompt("answers")).not.toContain("#Cover finished");
  expect(turns().filter((turn) => turn.unplanned)).toEqual([]);
}, 180_000);

it("starts each result's turn for its own job while the chat is on another one", async () => {
  await plan(ask("FIRST: print the menu", "SECOND: print the card"), [
    { key: "opens", match: ["FIRST: print the menu"], steps: [start("Menu", "FIRST-PART: make it")], reply: "I've started a subagent." },
    { key: "part", match: ["FIRST-PART"], gateFile: gate("menu"), reply: "The menu has 3 dishes." },
    { key: "second", match: ["SECOND: print the card"], readyFile: gate("card-runs"), gateFile: gate("card"), echoSteered: true, reply: "The card is printed." },
    { key: "first-answers", match: ["#Menu finished"], reply: "Your menu has 3 dishes." },
  ]);
  await expect.poll(() => existsSync(gate("card-runs")), { timeout: 60_000 }).toBe(true);
  open("menu");
  await expect.poll(() => ran("part"), { timeout: 60_000 }).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(ran("first-answers")).toBe(0);
  open("card");

  await expect.poll(() => answers().sort(), { timeout: 60_000 }).toEqual(["The card is printed.", "Your menu has 3 dishes."]);
  expect(prompt("first-answers")).toContain("FIRST: print the menu");
  expect(prompt("first-answers")).not.toContain("SECOND");
  expect(turns().filter((turn) => turn.unplanned)).toEqual([]);
}, 180_000);

it.each(["while the subagent works", "while the job reads the result"] as const)("still answers after a restart %s", async (when) => {
  const reading = when === "while the job reads the result";
  const id = reading ? "READ" : "WORK";
  await plan(ask(`${id}: print the map`), [
    { key: "opens", match: [`${id}: print the map`], steps: [start(`Map ${id}`, `${id}-PART: draw it`)], reply: "I've started a subagent." },
    { key: "part", match: [`${id}-PART`], readyFile: gate(`${id}-part`), ...(reading ? {} : { gateFile: gate(`${id}-go`) }), reply: "The map shows 5 streets." },
    { key: "part-again", match: ["Takodachi restarted while", `${id}-PART`], reply: "The map shows 5 streets." },
    { key: "answers", match: [`#Map ${id} finished`], ...(reading ? { readyFile: gate(`${id}-reads`), gateFile: gate(`${id}-go`) } : {}), reply: "Your map shows 5 streets." },
    { key: "answers-again", match: ["Takodachi restarted while", `#Map ${id} finished`], reply: "Your map shows 5 streets." },
  ]);
  await expect.poll(() => existsSync(gate(reading ? `${id}-reads` : `${id}-part`)), { timeout: 60_000 }).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  await server.stopKeepingTailscaleOnline();
  open(`${id}-go`);
  await server.start();

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["Your map shows 5 streets."]);
  expect(turns().filter((turn) => turn.unplanned)).toEqual([]);
}, 180_000);

it("goes on without a subagent the person stopped", async () => {
  await plan(ask("GONE: print the flyer"), [
    { key: "opens", match: ["GONE: print the flyer"], steps: [start("Flyer", "GONE-PART: make it")], reply: "I've started a subagent." },
    { key: "part", match: ["GONE-PART"], readyFile: gate("flyer-runs"), gateFile: gate("never"), reply: "Never said." },
    { key: "answers", match: ["#Flyer ended without a result", "the person stopped it"], reply: "I couldn't finish the flyer." },
  ]);
  await expect.poll(() => existsSync(gate("flyer-runs")), { timeout: 60_000 }).toBe(true);
  const flyer = (await subagents()).find((task) => task.title === "Flyer")!;
  await fetch(`${server.url}/api/bots/${press.id}/interrupt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId: flyer.threadId }) });

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["I couldn't finish the flyer."]);
}, 180_000);

it("waits for a subagent on another device, and for one that a subagent here started there", async () => {
  await plan(ask("FAR: print the atlas"), [
    { key: "opens", match: ["FAR: print the atlas"], steps: [start("Atlas", "FAR-ATLAS: make it", "server-a"), start("Index", "FAR-INDEX: make it")], reply: "I've started two subagents." },
    { key: "atlas", match: ["FAR-ATLAS"], gateFile: gate("atlas"), reply: "The atlas has 9 maps." },
    { key: "index", match: ["FAR-INDEX"], steps: [start("Names", "FAR-NAMES: collect them", "server-a")], reply: "I've started the names." },
    { key: "names", match: ["FAR-NAMES"], gateFile: gate("names"), reply: "There are 40 names." },
    { key: "index-done", match: ["#Names on server-a finished"], reply: "The index has 40 names." },
    { key: "half", match: ["#Atlas on server-a finished"], reply: "The atlas is in, the index is not." },
    { key: "answers", match: ["#Index finished"], reply: "Your atlas has 9 maps and 40 names." },
  ]);
  await expect.poll(() => ran("index"), { timeout: 60_000 }).toBe(1);
  open("atlas");
  await expect.poll(() => ran("half"), { timeout: 60_000 }).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(ran("answers")).toBe(0);
  expect(prompt("half")).toContain("Still open: #Index [thread id: ");
  open("names");

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["Your atlas has 9 maps and 40 names."]);
  expect(prompt("answers")).toContain("The index has 40 names.");
  expect([...turns(), ...turnsOn(away)].filter((turn) => turn.unplanned)).toEqual([]);
}, 180_000);

it("goes on without a subagent the person stopped on another device", async () => {
  await plan(ask("LOST: print the globe"), [
    { key: "opens", match: ["LOST: print the globe"], steps: [start("Globe", "LOST-PART: make it", "server-a")], reply: "I've started a subagent." },
    { key: "part", match: ["LOST-PART"], readyFile: gate("globe-runs"), gateFile: gate("never"), reply: "Never said." },
    { key: "answers", match: ["#Globe on server-a ended without a result", "the person stopped it"], reply: "I couldn't finish the globe." },
  ]);
  await expect.poll(() => existsSync(gate("globe-runs")), { timeout: 60_000 }).toBe(true);
  const hosted = JSON.parse(readFileSync(join(away.dataDir, "remote-threads.json"), "utf8")) as { hosted: Array<{ threadId: string; title: string }> };
  const globe = hosted.hosted.find((thread) => thread.title === "Globe")!;
  expect((await fetch(`${away.url}/api/bots/${press.id}/interrupt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId: globe.threadId }) })).ok).toBe(true);

  await expect.poll(answers, { timeout: 60_000 }).toEqual(["I couldn't finish the globe."]);
}, 180_000);
