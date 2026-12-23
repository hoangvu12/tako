import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { DesignSummary } from "../../packages/shared/design/design.ts";
import type { DesignExport, DesignExportRequest } from "../../packages/shared/design/export.ts";
import { designExportFilePath, designExportPath, designExportsPath, designPath, designsPath } from "../../packages/shared/design/routes.ts";
import { CHROME_PATH } from "../../scripts/testing/headless-chrome.ts";
import { decodePng } from "../../scripts/testing/png.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { extractZip } from "./zip-archive.ts";

type Bot = { id: string; threadId: string };

const POLL = { timeout: 120_000, interval: 100 };
const MANY = 300;

let server: RestartableServer, bot: Bot;
beforeAll(async () => {
  server = await launchRestartableServer({ scripted: true, env: { DUSK_CHROME_PATH: CHROME_PATH } });
  bot = await newBot("Ada");
}, 90_000);
afterAll(() => server?.close());

async function api(method: string, path: string, body?: unknown, expected = 200): Promise<any> {
  const response = await fetch(server.url + path, {
    method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = await response.json();
  expect(response.status, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(expected);
  return answer;
}

const newBot = async (name: string): Promise<Bot> => (await api("POST", "/api/bots", { name }, 201)).bot;

let turns = 0;
async function drawn(who: Bot, name: string, code: string, ...then: object[]): Promise<{ design: DesignSummary; answer: string; after: string[] }> {
  const key = `turn-${turns += 1}`;
  writeFileSync(server.planPath, JSON.stringify({ [who.id]: { script: [{ key, match: [`Draw ${name}.`], steps: [{ tool: "draw_design", arguments: { name, code } }, ...then], reply: "Done." }] } }));
  await api("POST", `/api/bots/${who.id}/messages`, { text: `Draw ${name}.`, threadId: who.threadId }, 202);
  const evidence = `${server.planPath}.evidence.jsonl`;
  const turn = () => (existsSync(evidence) ? readFileSync(evidence, "utf8").trim().split("\n") : []).map((line) => JSON.parse(line)).find(({ planKey }) => planKey === key);
  await expect.poll(() => Boolean(turn()), POLL).toBe(true);
  const { designs } = await api("GET", designsPath(who.id));
  const [answer, ...after] = turn().evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response.result.content[0].text);
  return { design: designs.find((one: DesignSummary) => one.name === name), answer, after };
}

const start = (design: DesignSummary, order: DesignExportRequest): Promise<DesignExport> => api("POST", designExportsPath(bot.id, design.id), order, 201);
const state = (design: DesignSummary, { id }: DesignExport): Promise<DesignExport> => api("GET", designExportPath(bot.id, design.id, id));

async function ready(design: DesignSummary, order: DesignExportRequest): Promise<DesignExport & { state: "ready" }> {
  const started = await start(design, order);
  await expect.poll(async () => (await state(design, started)).state, POLL).toBe("ready");
  return await state(design, started) as DesignExport & { state: "ready" };
}

async function downloaded(design: DesignSummary, { id }: DesignExport): Promise<{ name: string; type: string; bytes: Buffer }> {
  const response = await fetch(server.url + designExportFilePath(bot.id, design.id, id));
  expect(response.status).toBe(200);
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes.length).toBe(Number(response.headers.get("content-length")));
  return { name: /filename="([^"]+)"/.exec(response.headers.get("content-disposition")!)![1]!, type: response.headers.get("content-type")!, bytes };
}

async function unzipped(design: DesignSummary, made: DesignExport): Promise<{ name: string; folder: string }> {
  const { name, bytes } = await downloaded(design, made);
  const folder = join(server.dataDir, "tmp", `unzipped-${made.id}`);
  writeFileSync(`${folder}.zip`, bytes);
  await mkdir(folder);
  await extractZip(`${folder}.zip`, folder, { maxEntries: MANY + 10 });
  return { name, folder };
}

const DECK = `for (let i = 1; i <= ${MANY}; i += 1) Insert("canvas", { type: "frame", name: "Slide " + i, left: (i % 20) * 500, top: Math.floor(i / 20) * 1000, width: 390, height: 844, background: "#ffffff", children: [
  { type: "text", text: "Slide " + i, fontSize: 40, fontWeight: 700 }, { type: "frame", width: 200, height: 200, background: "linear-gradient(#e4572e, #29335c)", boxShadow: "0 8px 24px #0000001f" }] });`;

it("exports 300 Screens in the background: chats go on, the person sees how far it is, and can cancel it", async () => {
  const { design } = await drawn(bot, "Deck", DECK);
  expect(design.screens).toBe(MANY);

  const export3x = await start(design, { format: "png", scale: 3 });
  expect(export3x).toMatchObject({ state: "working", done: 0, of: MANY });
  await expect.poll(async () => (await state(design, export3x)).done, POLL).toBeGreaterThan(0);
  const { answer } = await drawn(await newBot("Bea"), "Poster", `TakeScreenshot(Insert("canvas", { type: "frame", width: 300, height: 200 }));`);
  expect(answer).toContain("Picture 1:");
  const meanwhile = await state(design, export3x);
  expect(meanwhile.state).toBe("working");
  expect(meanwhile.done).toBeLessThan(MANY);

  await api("DELETE", designExportPath(bot.id, design.id, export3x.id));
  expect(await api("GET", designExportPath(bot.id, design.id, export3x.id), undefined, 404)).toEqual({ error: "This export is gone. Start it again." });

  const all = await ready(design, { format: "webp" });
  expect(all).toMatchObject({ done: MANY, of: MANY, file: "deck.zip" });
  const { name, folder } = await unzipped(design, all);
  expect(name).toBe("deck.zip");
  for (const file of ["slide-1.webp", "slide-2.webp", `slide-${MANY}.webp`]) expect(readFileSync(join(folder, file)).toString("latin1", 8, 12)).toBe("WEBP");
}, 240_000);

it("gives one Screen as one picture, and web pages as a zip with all they need", async () => {
  const { design } = await drawn(bot, "Café / Menu 🎉", `for (const name of ["Front page", "Prices"]) Insert("canvas", { type: "frame", name, width: 200, height: 100, background: "#ff0000", children: [{ type: "text", text: name }] });`);
  const { screens } = await api("GET", designPath(bot.id, design.id));

  const picture = await downloaded(design, await ready(design, { format: "png", scale: 2, screen: screens[1] }));
  expect(picture).toMatchObject({ name: "prices@2x.png", type: "image/png" });
  const { width, height, pixel } = decodePng(picture.bytes);
  expect([width, height, pixel(399, 199)]).toEqual([400, 200, [255, 0, 0]]);

  const pages = await unzipped(design, await ready(design, { format: "html" }));
  expect(pages.name).toBe("cafe-menu.zip");
  for (const file of ["front-page.html", "prices.html", "styles.css", "files/InterVariable.woff2"]) expect(existsSync(join(pages.folder, file)), file).toBe(true);

  const alone = await unzipped(design, await ready(design, { format: "html", screen: screens[0] }));
  expect(readFileSync(join(alone.folder, "index.html"), "utf8")).toContain("Front page");
}, 120_000);

it.skipIf(!existsSync(CHROME_PATH))("gives the person and the bot all Screens as one PDF", async () => {
  const { design, after: [answer] } = await drawn(bot, "Slides", `for (const name of ["Start", "End"]) Insert("canvas", { type: "frame", name, width: 200, height: 100, background: "#ff0000", children: [{ type: "text", text: name }] });`,
    { tool: "export_design", arguments: { design: "Slides", format: "pdf" } });
  const [, path] = /\n(\/.+\/slides\/slides\.pdf) \| 2 pages$/.exec(answer!)!;
  expect(readFileSync(path!).toString("latin1", 0, 5)).toBe("%PDF-");

  const made = await ready(design, { format: "pdf" });
  expect(made).toMatchObject({ done: 2, of: 2 });
  const { name, type, bytes } = await downloaded(design, made);
  expect([name, type, bytes.toString("latin1", 0, 5)]).toEqual(["slides.pdf", "application/pdf", "%PDF-"]);
}, 120_000);

it("leaves nothing behind of an export that a stop of the server broke off", async () => {
  const { design } = await drawn(bot, "Long deck", DECK);
  const exports = join(server.dataDir, "tmp", "design-exports");
  const { id } = await start(design, { format: "png", scale: 3 });
  await expect.poll(async () => (await state(design, { id } as DesignExport)).done, POLL).toBeGreaterThan(0);
  await server.stop("SIGKILL");
  expect(readdirSync(join(exports, id))).not.toEqual([]);
  await server.start();
  await expect.poll(() => existsSync(join(exports, id)), POLL).toBe(false);
}, 240_000);

it("gives the person one Screen as an SVG, and says what in it is a picture", async () => {
  const { design } = await drawn(bot, "Rings", `for (const name of ["Ring", "Plain"]) Insert("canvas", { type: "frame", name, width: 80, height: 80, background: name === "Ring" ? "conic-gradient(#e4572e, #29335c)" : "#e4572e" });`);
  const { screens } = await api("GET", designPath(bot.id, design.id));
  const ring = await ready(design, { format: "svg", screen: screens[0] });
  expect(ring.picturesNote).toBe("Conic gradients are pictures inside ring.svg, not shapes.");
  expect(await downloaded(design, ring)).toMatchObject({ name: "ring.svg", type: "image/svg+xml" });
  expect((await ready(design, { format: "svg", screen: screens[1] })).picturesNote).toBeUndefined();
}, 60_000);

it("says why an export can't be made", async () => {
  const { design } = await drawn(bot, "Wall", `Insert("canvas", { type: "frame", name: "Wall", width: 5000, height: 5000 });`);
  const { id } = await start(design, { format: "png", scale: 3 });
  await expect.poll(() => api("GET", designExportPath(bot.id, design.id, id)), POLL).toMatchObject({ state: "failed", error: expect.stringContaining("15000 x 15000 pixels") });
  await api("GET", designExportFilePath(bot.id, design.id, id), undefined, 409);
  expect(await api("POST", designExportsPath(bot.id, design.id), { format: "gif" }, 400)).toEqual({ error: "format is one of png, jpeg, webp, svg, pdf, html." });
  await api("DELETE", designPath(bot.id, design.id));
  expect(await api("POST", designExportsPath(bot.id, design.id), { format: "png" }, 404)).toEqual({ error: "This Design was deleted." });
}, 60_000);
