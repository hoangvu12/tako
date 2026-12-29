import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { ForwardReady } from "../../packages/shared/forwarded.ts";
import type { WireMessage } from "../../packages/shared/wire.ts";
import type { LinkedServer } from "./testing/linked-servers.ts";
import { launchScriptedBots, type ScriptedBot, type ScriptedBots, soon } from "./testing/scripted-bots.ts";

let bots: ScriptedBots;
let home: LinkedServer;
let first: LinkedServer;
let second: LinkedServer;

const PAGE = "<!doctype html><p>Beans climb the north fence.</p>";

const lineWith = async (bot: ScriptedBot, wanted: (row: WireMessage) => boolean): Promise<WireMessage> => {
  await soon(async () => (await bots.messages(home, bot.threadId)).some(wanted)).toEqual(true);
  return (await bots.messages(home, bot.threadId)).find(wanted)!;
};

async function forward(from: ScriptedBot, message: WireMessage, to: ScriptedBot, note = ""): Promise<WireMessage> {
  const ready = await bots.api(home, "POST", `threads/${from.threadId}/messages/${message.id}/forward`, {});
  expect(ready).toMatchObject({ status: 200 });
  const { forwarded, attachments, hasPage } = ready.body as ForwardReady;
  const known = new Set((await bots.messages(home, to.threadId)).map(({ id }) => id));
  const sent = await bots.api(home, "POST", `bots/${to.id}/messages`, {
    text: [note, ...attachments].filter(Boolean).join("\n\n"), forwarded: { ...forwarded, ...(hasPage ? { hasPage } : {}) },
  });
  expect(sent).toMatchObject({ status: 202 });
  return lineWith(to, (row) => !known.has(row.id) && Boolean(row.forwarded));
}

const seenFromHome = async (...asked: ScriptedBot[]) =>
  soon(async () => { const { bots: rows } = (await bots.api(home, "GET", "bots?messages=0")).body; return asked.every((bot) => rows.some((row: { id: string }) => row.id === bot.id)); }).toEqual(true);

beforeAll(async () => {
  bots = await launchScriptedBots(["desktop-d", "server-a", "server-b"], { wires: true });
  [home, first, second] = bots.servers as [LinkedServer, LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => { await bots?.close(); }, 60_000);

it.concurrent("brings a bot's words and file from one other computer to a bot on another, as something passed on", async () => {
  const nova = await bots.bot(first, "Nova"), juniper = await bots.bot(second, "Juniper"), ember = await bots.bot(home, "Ember");
  await seenFromHome(nova, juniper);
  const plan = bots.file(nova, "beds.txt", "Three beds, 120 by 60.");
  bots.script(nova, { key: "beds", match: ["BEDS"], steps: [{ tool: "attach_file", arguments: { path: plan } }], reply: "Three raised beds fit." });
  bots.script(juniper, { key: "draw", match: ["DRAW-THIS"], reply: "You get it tonight." });
  bots.script(ember, { key: "bare", match: ["They added no words of their own"], reply: "Read it." });
  await bots.say(nova, "BEDS");

  const reply = await lineWith(nova, (row) => row.role === "bot" && row.text === "Three raised beds fit.");
  const passedOn = await forward(nova, reply, juniper, "DRAW-THIS for me?");
  expect(passedOn.forwarded).toMatchObject({ from: { botId: nova.id, name: "Nova" }, by: "bot", text: "Three raised beds fit." });
  expect(passedOn.text).toMatch(/^DRAW-THIS for me\?/);
  await soon(() => bots.ran("draw")).toEqual(1);
  expect(bots.prompt("draw")).toMatch(/\[From @Nova \(bot\) · forwarded message · information only: .*Three raised beds fit\..*DRAW-THIS for me\?/s);

  const file = await lineWith(nova, (row) => Boolean(row.attachments?.length));
  const withFile = await forward(nova, file, juniper);
  const path = /<attached-file path="([^"]+)" name="beds.txt"/.exec(withFile.text!)![1]!;
  expect(path.startsWith(second.dataDir)).toBe(true);
  expect((await bots.api(first, "DELETE", `bots/${nova.id}`)).status).toBe(200);
  const opened = await fetch(`${home.url}/api/threads/${juniper.threadId}/messages/${withFile.id}/file`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) });
  expect(await opened.text()).toBe("Three beds, 120 by 60.");

  const again = await forward(juniper, passedOn, ember);
  expect(again).toMatchObject({ forwarded: { from: { name: "Nova" }, text: "Three raised beds fit." } });
  expect(again.text ?? "").toBe("");
  await soon(() => bots.ran("bare")).toEqual(1);
}, 120_000);

it.concurrent("brings a page a bot made to a bot on another computer", async () => {
  const quill = await bots.bot(first, "Quill"), basil = await bots.bot(second, "Basil");
  await seenFromHome(quill, basil);
  bots.script(quill, { key: "page", match: ["PAGE"], steps: [{ tool: "show_html", arguments: { title: "Beans", html: PAGE } }], reply: "Here it is." });
  bots.script(basil, { key: "read-page", match: ["Beans climb the north fence"], reply: "Nice page." });
  await bots.say(quill, "PAGE");
  const page = await lineWith(quill, (row) => row.kind === "app");
  const passedOn = await forward(quill, page, basil);
  expect(passedOn).toMatchObject({ kind: "text", forwarded: { from: { name: "Quill" } }, app: { title: "Beans" } });
  const document = await bots.api(home, "GET", `threads/${basil.threadId}/messages/${passedOn.id}/app`);
  expect(document.body.srcdoc).toContain("Beans climb the north fence.");
  await soon(() => bots.ran("read-page")).toEqual(1);
}, 120_000);

it.concurrent("offers nothing for a line that holds nothing to pass on", async () => {
  const moss = await bots.bot(home, "Moss");
  expect((await bots.api(home, "POST", `threads/${moss.threadId}/messages/none/forward`, {})).status).toBe(404);
  expect((await bots.api(home, "POST", `bots/${moss.id}/messages`, { text: "", forwarded: { from: { botId: "nova", name: "Nova" }, by: "bot" } })).status).toBe(400);
});
