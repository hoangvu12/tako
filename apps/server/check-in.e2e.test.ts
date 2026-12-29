import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { DAY, own, startCheckInWorld, type CheckInWorld } from "./testing/check-in-world.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld();
}, 120_000);
afterAll(() => world?.close());

const NOTHING_SAID = { tell: [], never: [], quiet: null };

it("does nothing until it is switched on", async () => {
  const { planner, dump, api, view, restart, write, switchOn } = world;
  await write(planner, "Plan the week.");
  rmSync(dump, { force: true });
  await api("PATCH", "/api/check-in", { looksPerDay: 1 });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect(await view()).toEqual({ status: { enabled: false, looksPerDay: 1 }, tellMe: NOTHING_SAID, looks: [], running: null, weekUsd: 0 });
  expect(existsSync(dump)).toBe(false);
  await switchOn();
  expect((await api("GET", "/api/config")).checkIn).toEqual({ enabled: true, looksPerDay: 3 });
}, 60_000);

it("covers four weeks in its first look, goes on once from its note, and then skips a look without an AI turn when nothing is new", async () => {
  const { main, planner, dump, nextLook, promptsTo } = world;
  expect(await nextLook()).toMatchObject({ outcome: { kind: "quiet" }, wokeBy: [{ kind: "chat", botId: planner.id }] });
  expect(promptsTo("the helper's part").at(-1)).toContain("This is your first look at this person");
  expect(await nextLook()).toMatchObject({ outcome: { kind: "quiet" }, wokeBy: [] });
  expect(promptsTo("the helper's part").at(-1)).not.toContain("This is your first look at this person");
  rmSync(dump, { force: true });
  expect(await nextLook()).toMatchObject({ botId: main.id, wokeBy: [], read: [], outcome: { kind: "skipped", why: "nothing-new" }, costUsd: 0 });
  expect(existsSync(dump)).toBe(false);
}, 60_000);

it("pauses itself after two weeks without an answer, says so once, and starts again when switched on", async () => {
  const { main, view, said, restart, nextLook, switchOn } = world;
  expect((await nextLook((state) => { state.answeredAt = 0; state.sent = [{ at: Date.now() - 15 * DAY, threadId: main.threadId }]; })).outcome).toEqual({ kind: "paused" });
  expect((await view()).status).toMatchObject({ enabled: false, pausedAt: expect.any(Number) });
  const line = "I paused my check-in, because I wrote to you for two weeks and got no answer. Turn it on again whenever you want.";
  await expect.poll(said).toContain(line);
  await restart();
  expect((await view()).looks[0]!.outcome).toEqual({ kind: "paused" });
  expect((await said()).filter((text) => text === line)).toHaveLength(1);

  await switchOn();
  expect((await nextLook()).outcome).toEqual({ kind: "skipped", why: "nothing-new" });
}, 90_000);

it("with no app connected, a due promise and a line to another bot wake a look, which reads chats and memory and may find nothing to tell", async () => {
  const { server, main, planner, dump, api, threadsOfMain, nextLook, write, inALook, promptsTo } = world;
  const notes = join(server.dataDir, "workspaces", main.id, "memory");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "commitments.md"), "## Open\n- Send Asha the deck · who: Asha is waiting · due 2026-01-05\n");
  await write(planner, "Move the offsite to Friday.");
  inALook({ helper: [own("session_search", { query: "offsite Friday", bot: "Planner" }), own("recall_memory", { query: "Asha" })] });
  const before = await threadsOfMain(), look = await nextLook();
  expect(look).toMatchObject({ outcome: { kind: "quiet" }, costUsd: 0.01, refused: [], asked: ["What changed since this morning?"], found: ["Nothing that matters"] });
  expect(look).not.toHaveProperty("did");
  expect(promptsTo("a report from your check-in")).toEqual([]);
  expect(look.wokeBy).toEqual([
    { kind: "chat", botId: planner.id, name: "Planner", at: expect.any(Number) },
    { kind: "promise", text: "Send Asha the deck", due: "2026-01-05" },
  ]);
  expect(look.read).toEqual([{ kind: "promises" }, { kind: "chat", botId: planner.id, name: "Planner" }, { kind: "memory" }]);
  expect((await api("GET", "/api/to-do")).items).toMatchObject([{ name: "Send Asha the deck", line: "Asha is waiting", waitsFor: "person", due: "2026-01-05" }]);
  expect(existsSync(join(notes, "commitments.md"))).toBe(false);
  expect(await threadsOfMain()).toEqual(before);
  expect(await api("GET", "/api/routines")).toMatchObject({ routines: [], runs: [] });
  expect(Object.keys(JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers).sort()).toEqual(["agents", "apps", "tako"]);
}, 90_000);

it("ends a look whose helper left no note as failed, and looks at the same news again", async () => {
  const { planner, callsFile, nextLook, write, inALook } = world;
  await write(planner, "Move the offsite to Monday.");
  writeFileSync(callsFile, "[]");
  expect((await nextLook()).outcome).toMatchObject({ kind: "failed" });
  inALook();
  expect(await nextLook()).toMatchObject({ outcome: { kind: "quiet" }, wokeBy: [{ kind: "chat", botId: planner.id }] });
}, 90_000);

it("shows what the person told the bot in chat, and takes changes only it can keep", async () => {
  const { main, callsFile, api, view, write } = world;
  writeFileSync(callsFile, JSON.stringify([
    { name: "tell_me_about", server: "agents", input: { rule: "never", text: "crypto prices" }, for: "No crypto" },
    { name: "tell_me_about", server: "agents", input: { rule: "quiet", text: "21:30 to 08:00" }, for: "No crypto" },
  ]));
  await write(main, "No crypto please, and nothing between 21:30 and 8.");
  expect((await view()).tellMe).toEqual({ tell: [], never: ["crypto prices"], quiet: { from: "21:30", to: "08:00" } });
  expect(await api("POST", "/api/check-in/tell-me", { rule: "tell", text: "Crypto prices" })).toEqual({ tell: ["Crypto prices"], never: [], quiet: { from: "21:30", to: "08:00" } });
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "08:00 to 08:00" }, 400);
  await api("DELETE", "/api/check-in/tell-me", { rule: "tell" }, 400);
  await api("PATCH", `/api/bots/${main.id}`, { memoryEnabled: false });
  await api("POST", "/api/check-in/tell-me", { rule: "tell", text: "Flight changes" }, 409);
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" }, 409);
  await api("PATCH", `/api/bots/${main.id}`, { memoryEnabled: true });
  await api("DELETE", "/api/check-in/tell-me", { rule: "tell", text: "Crypto prices" });
  expect(await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" })).toEqual(NOTHING_SAID);
}, 60_000);
