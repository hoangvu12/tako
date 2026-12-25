import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import type { AccountChoices } from "./connector-account-choice.ts";
import type { HomeView } from "../../packages/shared/home.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const ORDER_PREF = "duskbot.sidebarSectionOrder.v1";
const ORDER = JSON.stringify(["section:Research-7f3a", "builtin:bots", "order-marker-51c2"]);
const SHOWS = { timeout: 20_000 };
const EMPTY_SECTION = "Research-7f3a";

let linked: LinkedServers;
let apps: FakeApps;
let desktopD: LinkedServer;
let laptopC: LinkedServer;
let serverA: LinkedServer;
let writerId: string;

async function api<T = any>(server: LinkedServer, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json() as T };
}

const sections = (server: LinkedServer) => api<{ sections?: string[]; error?: string }>(server, "/api/sidebar-sections");
const prefs = (server: LinkedServer) => api<{ prefs: Record<string, { value: string | null; at: number }> }>(server, "/api/settings-sync/ui").then((answer) => answer.body.prefs);
const setPref = (server: LinkedServer, name: string, value: string) => api(server, "/api/settings-sync/ui", { method: "PUT", body: { name, value, at: Date.now() } });
const sectionOf = (server: LinkedServer, botId: string) =>
  api<{ bots: Array<{ id: string; section?: string }> }>(server, "/api/bots?messages=0").then((answer) => answer.body.bots.find((bot) => bot.id === botId)?.section);

function unlessGone<T>(read: () => T): T | undefined {
  try { return read(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
function filesUnder(dir: string): string[] {
  return (unlessGone(() => readdirSync(dir, { withFileTypes: true })) ?? []).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}
const holding = (server: LinkedServer, text: string) => filesUnder(server.dataDir).filter((path) => unlessGone(() => readFileSync(path, "utf8"))?.includes(text));

beforeAll(async () => {
  apps = await startFakeApps();
  linked = await launchLinkedServers(["desktop-d", "laptop-c", "server-a"], { env: { DUSK_APP_CATALOG_DIR: apps.catalogDir } });
  [desktopD, laptopC, serverA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  expect((await api<HomeView>(desktopD, "/api/home", { method: "PUT", body: { home: desktopD.id } })).status).toBe(200);
  for (const server of [laptopC, serverA]) {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const { body } = await api<HomeView>(server, "/api/home");
      if (body.home === desktopD.id && body.reachable) break;
      if (Date.now() > deadline) throw new Error(`${server.host} did not follow Home: ${JSON.stringify(body)}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  await runControlDusk(["new-bot", "--name", "Writer", "--url", laptopC.url]);
  writerId = (await api<{ bots: Array<{ id: string; name: string }> }>(laptopC, "/api/bots?messages=0")).body.bots.find((bot) => bot.name === "Writer")!.id;
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await apps?.close();
}, 60_000);

it("a section order and sections changed on Laptop C are read back on Server A straight from Home", async () => {
  expect((await setPref(laptopC, ORDER_PREF, ORDER)).body).toMatchObject({ ok: true });
  expect((await prefs(serverA))[ORDER_PREF]?.value).toBe(ORDER);

  expect((await api(laptopC, "/api/sidebar-sections", { method: "POST", body: { name: EMPTY_SECTION } })).status).toBe(200);
  expect((await sections(serverA)).body.sections).toContain(EMPTY_SECTION);

  expect((await api(laptopC, "/api/sidebar-sections", { method: "POST", body: { name: "Clients", botIds: [writerId] } })).status).toBe(200);
  expect((await sections(serverA)).body.sections).toContain("Clients");

  const renamed = await api(serverA, "/api/sidebar-sections?section=Clients", { method: "PATCH", body: { name: "Customers" } });
  expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
  expect(await sectionOf(laptopC, writerId)).toBe("Customers");
  const onHome = (await sections(desktopD)).body.sections;
  expect(onHome).toContain("Customers");
  expect(onHome).not.toContain("Clients");
}, 60_000);

describe("a default account chosen on another device reaches Laptop C", () => {
  const choices = () => api<AccountChoices>(laptopC, "/api/connectors/account-choices").then((answer) => answer.body);
  const writersPick = async (slug: string) => (await choices()).bots[writerId]?.[slug];
  const takeDefault = async (slug: string, accountId: string) =>
    expect((await api(serverA, `/api/connectors/${slug}/account-choice`, { method: "PUT", body: { accountId } })).status).toBe(200);

  it("where a bot keeps the connected account it followed, until any device disconnects that account", async () => {
    const connect = async (label: string) => {
      const { status, body } = await api<{ account: ConnectedAccount }>(laptopC, "/api/connectors/apps/gmail/key", { method: "POST", body: { label, values: apps.key } });
      expect(status, JSON.stringify(body)).toBe(201);
      return body.account.id;
    };
    const studio = await connect("Studio");
    await expect.poll(async () => (await choices()).defaults.gmail, { timeout: 20_000 }).toBe(studio);
    const shop = await connect("Shop");
    await takeDefault("gmail", shop);
    await expect.poll(async () => (await choices()).defaults.gmail, SHOWS).toBe(shop);
    expect(await writersPick("gmail")).toBe(studio);

    expect((await api(serverA, `/api/connectors/accounts/${studio}`, { method: "DELETE" })).status).toBe(200);
    await expect.poll(() => writersPick("gmail"), { timeout: 20_000 }).toBeUndefined();
    expect((await choices()).defaults.gmail).toBe(shop);
  }, 60_000);

  it("where a bot keeps the app's own server it used, until that server is removed", async () => {
    for (const name of ["deepwiki", "deepwiki-2"]) {
      expect((await api(laptopC, "/api/mcp/servers", { method: "POST", body: { name, type: "http", url: "https://mcp.deepwiki.com/mcp" } })).status).toBe(201);
      expect((await api(laptopC, `/api/mcp/servers/${name}`, { method: "PATCH", body: { enabled: true } })).status).toBe(200);
    }
    const switchedOn = async (server: LinkedServer) => (await api<{ servers: Array<{ name: string; enabled: boolean }> }>(server, "/api/mcp/servers")).body.servers.filter(({ enabled }) => enabled).map(({ name }) => name);
    await expect.poll(() => switchedOn(serverA), SHOWS).toEqual(["deepwiki", "deepwiki-2"]);
    expect(await switchedOn(laptopC)).toEqual(["deepwiki", "deepwiki-2"]);
    await takeDefault("mcp-deepwiki", "deepwiki-2");
    await expect.poll(() => writersPick("mcp-deepwiki"), SHOWS).toBe("deepwiki");
    expect((await api(laptopC, "/api/mcp/servers/deepwiki", { method: "DELETE" })).status).toBe(200);
    expect(await writersPick("mcp-deepwiki")).toBeUndefined();
  }, 30_000);
});

describe("the person's own things are the same on every device", () => {
  it("a language, a look, a contact and the profile picture chosen on Laptop C show on Server A at once, and stay there while Laptop C is off", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const uploaded = await fetch(`${laptopC.url}/api/attachments`, { method: "POST", headers: { "content-type": "image/png" }, body: Buffer.from(png, "base64") });
    const picture = `/api/attachments/${(await uploaded.json() as { path: string }).path.split(/[\\/]/).pop()}`;
    expect((await api(laptopC, "/api/config", { method: "PATCH", body: { language: "de", profile: { name: "Alex", avatarUrl: picture } } })).status).toBe(200);
    expect((await setPref(laptopC, "dusk-skin", "midnight")).body).toMatchObject({ ok: true });
    expect((await api(laptopC, "/api/vault/contacts", { method: "POST", body: { name: "Mira", emails: ["mira@a.example"] } })).status).toBe(201);
    await expect.poll(async () => {
      const [{ body: config }, { body: vault }, ui] = await Promise.all([api(serverA, "/api/config"), api(serverA, "/api/vault/contacts"), prefs(serverA)]);
      return [config.language, config.profile.name, config.profile.avatarUrl, ui["dusk-skin"]?.value, vault.contacts.map(({ name }: { name: string }) => name)];
    }, SHOWS).toEqual(["de", "Alex", picture, "midnight", ["Mira"]]);
    await laptopC.stop();
    try {
      expect(Buffer.from(await (await fetch(`${serverA.url}${picture}`)).arrayBuffer()).toString("base64")).toBe(png);
    } finally {
      await laptopC.start();
    }
  }, 60_000);

  it("what is changed on two devices while Home is away is offered on both afterwards, and either choice settles it everywhere", async () => {
    await desktopD.stop();
    try {
      expect((await setPref(laptopC, "dusk-skin", "linen")).body).toMatchObject({ ok: true });
      expect((await setPref(serverA, "dusk-skin", "meadow")).body).toMatchObject({ ok: true });
    } finally {
      await desktopD.start();
    }
    const kept = (server: LinkedServer) => api<{ kept: Array<{ id: string; name: string; value: unknown; from: string }> }>(server, "/api/kept-values").then((answer) => answer.body.kept);
    await expect.poll(() => kept(serverA), SHOWS).toEqual([expect.objectContaining({ name: "ui.dusk-skin", value: "linen" })]);
    await expect.poll(async () => (await prefs(laptopC))["dusk-skin"]?.value, SHOWS).toBe("meadow");
    expect((await api(serverA, `/api/kept-values/${(await kept(serverA))[0]!.id}/use`, { method: "POST" })).body).toEqual({ kept: [] });
    await expect.poll(async () => [(await prefs(laptopC))["dusk-skin"]?.value, await kept(laptopC)], SHOWS).toEqual(["linen", []]);
  }, 90_000);
});

it("keeps Home's section list and section order only in Home's data folder", async () => {
  for (const server of [laptopC, serverA]) {
    expect(holding(server, EMPTY_SECTION), server.host).toEqual([]);
    expect(holding(server, "order-marker-51c2"), server.host).toEqual([]);
  }
  expect(holding(desktopD, EMPTY_SECTION).length).toBeGreaterThan(0);
  expect(holding(desktopD, "order-marker-51c2").length).toBeGreaterThan(0);
}, 30_000);

it("with Home stopped, Laptop C says the shared settings are unavailable and keeps its own settings and bots", async () => {
  await desktopD.stop();
  try {
    const listed = await sections(laptopC);
    expect(listed.status).toBe(503);
    expect(listed.body.error).toMatch(/Home is unavailable/);
    expect((await prefs(laptopC))[ORDER_PREF]).toBeUndefined();
    const refused = await setPref(laptopC, ORDER_PREF, "[]");
    expect(refused.status).toBe(503);
    expect(refused.body.error).toMatch(/Home is unavailable/);
    expect((await api(laptopC, "/api/sidebar-sections?section=Customers", { method: "PATCH", body: { name: "Buyers" } })).status).toBe(503);

    expect((await setPref(laptopC, "dusk-skin", "paper")).body).toMatchObject({ ok: true });
    expect((await prefs(laptopC))["dusk-skin"]?.value).toBe("paper");
    expect(await sectionOf(laptopC, writerId)).toBe("Customers");
  } finally {
    await desktopD.start();
  }
  await expect.poll(async () => (await sections(laptopC)).status, { timeout: 20_000 }).toBe(200);
  expect((await prefs(laptopC))[ORDER_PREF]?.value).toBe(ORDER);
}, 90_000);
