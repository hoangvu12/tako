import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import type { Design, DesignSummary } from "../../packages/shared/design/design.ts";
import { designFilePath, designPath, designPicturePath, designsPath } from "../../packages/shared/design/routes.ts";
import { encodePng } from "../../scripts/testing/png.ts";
import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

let linked: LinkedServers;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<any> {
  const response = await fetch(server.url + path, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return JSON.parse(text);
}
async function bytesAt(server: LinkedServer, path: string): Promise<Buffer> {
  const response = await fetch(server.url + path);
  expect(response.status, path).toBe(200);
  return Buffer.from(await response.arrayBuffer());
}
const ownMainBot = async (server: LinkedServer): Promise<{ id: string; threadId: string } | undefined> =>
  (await api(server, "GET", "/api/bots?messages=0", undefined, { [OWN_ONLY_HEADER]: "1" })).bots.find((bot: { defaultBot?: boolean }) => bot.defaultBot);
const cardIn = async (server: LinkedServer, threadId: string): Promise<DesignCardPayload | undefined> =>
  (await api(server, "GET", `/api/threads/${threadId}/messages`)).messages.find((message: { kind?: string }) => message.kind === "design")?.design;

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["home-a", "server-a"], { scripted: true });
}, 120_000);
afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("gives the Designs, the saved jobs and the to-do list of a main bot that joins the one on Home to that bot, and its old chat still shows and opens them", async () => {
  const [home, serverA] = linked.servers as [LinkedServer, LinkedServer];
  const main = (await ownMainBot(home))!, old = (await ownMainBot(serverA))!;
  const photo = join(serverA.dataDir, "workspaces", old.id, "photo.png"), photoBytes = encodePng(30, 20, () => [255, 0, 0]);
  mkdirSync(dirname(photo), { recursive: true });
  writeFileSync(photo, photoBytes);
  const code = `Insert(Insert("canvas", { type: "frame", name: "Home", width: 390, height: 200 }), { type: "image", src: ${JSON.stringify(photo)} });`;
  writeFileSync(serverA.planPath, JSON.stringify({ [old.id]: { script: [{ key: "draw", match: ["Draw a shop."], steps: [{ tool: "draw_design", arguments: { name: "Shop app", code } }], reply: "Drawn." }] } }));
  await api(serverA, "POST", `/api/bots/${old.id}/messages`, { text: "Draw a shop." });
  await expect.poll(async () => (await cardIn(serverA, old.threadId))?.picture?.file, POLL).toMatch(/-1\.png$/);
  await expect.poll(async () => (await api(serverA, "GET", designsPath(old.id))).designs[0]?.picture?.file, POLL).toMatch(/-1\.png$/);
  const card = (await cardIn(serverA, old.threadId))!;
  const picture = await bytesAt(serverA, designPicturePath(old.id, card.picture!.file));

  const job = { id: "order-a-mug", title: "Order a mug", site: "shop.example", ways: [{ system: "website", blanks: [], steps: [{ do: "open", url: "https://shop.example/", shown: [] }], places: [] }], learnedAt: 1, firstTookMs: 1, requests: [] };
  const jobs = join(serverA.dataDir, "bots", old.id, "jobs");
  mkdirSync(jobs, { recursive: true });
  writeFileSync(join(jobs, "order-a-mug.json"), JSON.stringify(job));

  const { bot: ledger } = await api(serverA, "POST", "/api/bots", { name: "Ledger" });
  await api(serverA, "PUT", "/api/main-bot", { botId: ledger.id });
  await api(serverA, "POST", "/api/to-do", { name: "Order more mugs" });

  const { confirm } = await api(home, "GET", `/api/home/plan?home=${home.id}`);
  await api(home, "PUT", "/api/home", { home: home.id, confirm });
  await expect.poll(() => ownMainBot(serverA), POLL).toBeUndefined();

  await expect.poll(async () => (await api(home, "GET", designsPath(main.id))).designs as DesignSummary[], POLL).toMatchObject([{ id: card.designId, name: "Shop app", picture: { file: expect.stringMatching(/-1\.png$/) } }]);
  expect((await api(home, "GET", `/api/bots/${main.id}/known-jobs`)).jobs).toMatchObject([{ id: "order-a-mug", title: "Order a mug", where: "shop.example", ways: [{ steps: [{ do: "open", address: ["https://shop.example/"] }] }] }]);
  await expect.poll(async () => (await api(home, "GET", "/api/to-do")).items, POLL).toMatchObject([{ name: "Order more mugs" }]);
  for (const time of ["first", "second"]) expect(await api(home, "DELETE", `/api/bots/${main.id}/known-jobs/order-a-mug`), time).toEqual({ ok: true });
  expect((await api(home, "GET", `/api/bots/${main.id}/known-jobs`)).jobs).toEqual([]);
  const shown = (await cardIn(home, old.threadId))!;
  expect(shown).toEqual({ ...card, botId: main.id });
  expect(await bytesAt(home, designPicturePath(shown.botId, shown.picture!.file))).toEqual(picture);
  const design: Design = await api(home, "GET", designPath(shown.botId, shown.designId));
  expect(design.botId).toBe(main.id);
  const image = Object.values(design.nodes).find(({ type }) => type === "image")!;
  expect(await bytesAt(home, designFilePath(main.id, String(image.src)))).toEqual(photoBytes);
  expect(await api(home, "PATCH", designPath(main.id, design.id), { name: "Corner shop" })).toMatchObject({ name: "Corner shop", revision: 2 });

  const plan = await api(home, "GET", `/api/home/plan?home=${serverA.id}`);
  await api(home, "PUT", "/api/home", { home: serverA.id, confirm: plan.confirm });
  await expect.poll(async () => (await ownMainBot(serverA))?.id, POLL).toBe(main.id);
  await expect.poll(async () => (await api(serverA, "GET", "/api/to-do")).items, POLL).toMatchObject([{ name: "Order more mugs" }]);
}, 240_000);
