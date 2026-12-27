import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";

interface Bot { id: string; threadId: string }

describe("a call that cannot start says why", () => {
  let linked: LinkedServers;
  let here: LinkedServer;
  let there: LinkedServer;
  let nova: Bot;
  let moss: Bot;
  let quill: Bot;

  const api = async (server: LinkedServer, method: string, path: string, body?: unknown) => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as any };
  };
  const call = (body: object) => api(here, "POST", "voice/call/start", { client: "desktop", ...body });

  beforeAll(async () => {
    linked = await launchLinkedServers(["Studio PC", "Workshop PC"], { env: { TAKO_NO_TEST_BOTS: "1" } });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
    await api(here, "PUT", "home", { home: there.id });
    nova = (await api(here, "POST", "bots", { name: "Nova" })).body.bot;
    moss = (await api(here, "POST", "bots", { name: "Moss" })).body.bot;
    quill = (await api(there, "POST", "bots", { name: "Quill" })).body.bot;
    await vi.waitFor(async () => expect((await api(here, "GET", "bots?messages=0")).body.bots.map(({ id }: Bot) => id)).toContain(quill.id), { timeout: 20_000, interval: 250 });
  }, 120_000);

  afterAll(async () => { await linked?.close(); }, 60_000);

  it("when no computer has the bot, or the chat is not one of the bot's", async () => {
    expect(await call({ botId: "never-made" })).toMatchObject({ status: 404, body: { trouble: "gone" } });
    expect(await call({ botId: nova.id, threadId: moss.threadId })).toMatchObject({ status: 404, body: { trouble: "gone" } });
  });

  it("when the request makes no sense", async () => {
    expect(await call({ botId: nova.id, client: "toaster" })).toMatchObject({ status: 400, body: { trouble: "app-failed" } });
  });

  it("names the computer the bot lives on, and says when that one is offline", async () => {
    expect(await call({ botId: quill.id, threadId: quill.threadId })).toMatchObject({ status: 409, body: { trouble: "bot-elsewhere", device: "Workshop PC" } });
    await there.stop();
    expect(await call({ botId: quill.id, threadId: quill.threadId })).toMatchObject({ status: 503, body: { trouble: "bot-away", device: "Workshop PC" } });
    expect(await call({ botId: "not-in-the-last-list" }), "Home is offline too, so nobody can say this bot is gone").toMatchObject({ status: 503, body: { trouble: "home-away" } });
    expect(await call({ botId: nova.id, threadId: "deleted" }), "this computer has the bot, so it knows the chat is gone").toMatchObject({ status: 404, body: { trouble: "gone" } });
  }, 60_000);
});

it("does not call a chat gone while a connected computer has not told Home which bots it has", async () => {
  const linked = await launchLinkedServers(["Studio PC", "Workshop PC"], { wires: true, env: { TAKO_NO_TEST_BOTS: "1" } });
  try {
    const firstHome = (await (await fetch(`${linked.servers[0]!.url}/api/home`)).json() as { home: string }).home;
    const at = linked.servers.findIndex(({ id }) => id !== firstHome);
    const here = linked.servers[at]!;
    const call = async () => {
      const answer = await fetch(`${here.url}/api/voice/call/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ botId: "not-listed-yet", client: "desktop" }) });
      return { status: answer.status, body: await answer.json() };
    };
    const letThrough = linked.wires[at]!.hold(({ route }) => route === "index-write");
    await fetch(`${here.url}/api/home`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ home: here.id }) });
    expect(await call()).toMatchObject({ status: 503, body: { trouble: "not-ready" } });
    letThrough();
    await expect.poll(call, { timeout: 20_000 }).toMatchObject({ status: 404, body: { trouble: "gone" } });
  } finally {
    await linked.close();
  }
}, 120_000);
