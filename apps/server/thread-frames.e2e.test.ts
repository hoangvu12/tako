import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import type { WireBot } from "../../packages/shared/wire.ts";
import { launchVerificationServer } from "../../scripts/control-dusk.ts";
import { mergeChangedThreads } from "../web/src/state/changed-threads.ts";
import { launchScriptedBots } from "./testing/scripted-bots.ts";
import { openSse, type SseRecorder } from "./testing/sse.ts";

const POLL = { timeout: 30_000, interval: 100 };

const withoutPage = ({ messages: _messages, hasMore: _hasMore, activeLeafId: _activeLeafId, ...bot }: any): WireBot => bot;

function heldBy({ frames }: SseRecorder, start: WireBot): WireBot {
  let bot = start;
  for (const frame of frames) {
    if (frame.bot?.id !== start.id) continue;
    const sent = withoutPage(frame.bot);
    if (frame.kind === "bot") bot = sent;
    if (frame.kind === "bot.threads") bot = { ...sent, tasks: mergeChangedThreads(bot.tasks, sent.tasks!, frame.threadIds) };
  }
  return bot;
}
const kindsFor = ({ frames }: SseRecorder, botId: string) => new Set(frames.filter((frame) => frame.bot?.id === botId).map((frame) => frame.kind));

it("keeps a page that takes changed threads level with one that takes whole bots, through a turn, a deletion and a reconnect", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}/api/${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
    return await response.json() as any;
  };
  const open = (query: string) => openSse(`${url}/api/events?${query}`, { origin: url });
  const streams: SseRecorder[] = [];
  try {
    const { bot } = await api("POST", "bots", { name: "Scout" });
    const threadIds = [bot.threadId as string];
    for (const title of ["Second", "Third", "Fourth"]) threadIds.push((await api("POST", `bots/${bot.id}/tasks`, { title, select: false })).task.threadId);
    const gate = join(dataDir, "report.gate");
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "report", match: ["Write the report."], gateFile: gate, reply: "Report written." }] } }));
    const whole = await open("screens=off"), changed = await open("threads=changed");
    streams.push(whole, changed);
    const start = withoutPage((await api("GET", "bots?messages=0")).bots.find((one: WireBot) => one.id === bot.id));
    const level = async (what: (held: WireBot) => boolean) => {
      await vi.waitFor(() => expect(what(heldBy(whole, start))).toBe(true), POLL);
      await vi.waitFor(() => expect(heldBy(changed, start)).toEqual(heldBy(whole, start)), POLL);
    };
    const thread = (held: WireBot, threadId: string) => held.tasks!.find((task) => task.threadId === threadId);

    await api("PATCH", `bots/${bot.id}`, { description: "Looks things up" });
    await api("PATCH", `bots/${bot.id}/tasks/${threadIds[1]}`, { title: "Renamed" });
    await level((held) => thread(held, threadIds[1]!)?.title === "Renamed");

    const beforeCut = heldBy(changed, start);
    const cut = await open("threads=changed");
    const { cursor } = await cut.until((frame) => frame.kind === "hello");
    cut.close();

    await api("POST", `bots/${bot.id}/messages`, { threadId: threadIds[3], text: "Write the report." });
    await level((held) => thread(held, threadIds[3]!)?.busy === true);
    writeFileSync(gate, "");
    await level((held) => thread(held, threadIds[3]!)?.busy === false && thread(held, threadIds[3]!)?.unread === true);
    await api("DELETE", `bots/${bot.id}/tasks/${threadIds[2]}`);
    await level((held) => !thread(held, threadIds[2]!));

    expect(kindsFor(changed, bot.id)).toEqual(new Set(["bot", "bot.threads"]));
    expect(kindsFor(whole, bot.id)).toEqual(new Set(["bot"]));

    const back = await open(`threads=changed&since=${encodeURIComponent(cursor)}`);
    streams.push(back);
    expect(await back.until((frame) => frame.kind === "hello")).toMatchObject({ resumed: true });
    await vi.waitFor(() => expect(heldBy(back, beforeCut)).toEqual(heldBy(whole, start)), POLL);
  } finally {
    for (const stream of streams) stream.close();
    await fixture.close();
  }
}, 120_000);

it("shows a thread that runs on another device and a change made at home in the windows of both devices", async () => {
  const s = await launchScriptedBots(["desktop-d", "server-a"]);
  const [desktopD, serverA] = s.servers as [typeof s.servers[number], typeof s.servers[number]];
  const streams: SseRecorder[] = [];
  try {
    expect((await s.api(desktopD, "PUT", "home", { home: desktopD.id })).status).toBe(200);
    const bot = await s.bot(desktopD, "Writer", "full");
    for (const title of ["Second", "Third"]) expect((await s.api(desktopD, "POST", `bots/${bot.id}/tasks`, { title, select: false })).status).toBe(201);
    s.script(bot,
      { key: "start", match: ["Count them elsewhere."], steps: [{ tool: "start_thread", arguments: { title: "Count files", message: "Count the files.", device: "server-a" } }], reply: "Started." },
      { key: "count", match: ["Count the files."], gateFile: s.gate("counted"), reply: "Seven files." });
    await vi.waitFor(async () => expect((await s.api(serverA, "GET", "bots?messages=0")).body.bots.map((one: WireBot) => one.id)).toContain(bot.id), POLL);
    const [whole, changed, there] = await Promise.all([openSse(`${desktopD.url}/api/events`), openSse(`${desktopD.url}/api/events?threads=changed`), openSse(`${serverA.url}/api/events?threads=changed`)]);
    streams.push(whole, changed, there);
    const listed = async (server: typeof desktopD) => withoutPage((await s.api(server, "GET", "bots?messages=0")).body.bots.find((one: WireBot) => one.id === bot.id));
    const here = await listed(desktopD), starts = new Map([[whole, here], [changed, here], [there, await listed(serverA)]]);
    const shownIn = (stream: SseRecorder) => heldBy(stream, starts.get(stream)!);
    const hosted = (stream: SseRecorder) => shownIn(stream).tasks?.find((task) => task.hostedOn === serverA.id);

    await s.say(bot, "Count them elsewhere.");
    await vi.waitFor(() => expect(hosted(changed)).toMatchObject({ title: "Count files", busy: true }), POLL);
    await vi.waitFor(() => expect(hosted(there)).toMatchObject({ title: "Count files", busy: true }), POLL);
    s.open("counted");
    await vi.waitFor(() => expect(hosted(changed)).toMatchObject({ title: "Count files", busy: false }), POLL);
    await s.settled(bot);
    const [second] = (await s.tasks(bot)).filter((task) => task.title === "Second");
    expect((await s.api(desktopD, "PATCH", `bots/${bot.id}/tasks/${second!.threadId}`, { title: "Renamed at home" })).status).toBe(200);
    for (const stream of streams) {
      await vi.waitFor(() => expect(shownIn(stream).tasks?.map((task) => task.title)).toEqual(expect.arrayContaining(["Renamed at home", "Third", "Count files"])), POLL);
    }
    await vi.waitFor(() => expect(shownIn(changed)).toEqual(shownIn(whole)), POLL);
    expect(kindsFor(changed, bot.id)).toContain("bot.threads");
    expect(kindsFor(there, bot.id)).toEqual(new Set(["bot"]));
  } finally {
    for (const stream of streams) stream.close();
    await s.close();
  }
}, 240_000);
