import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { startDeepgramStandIn } from "./stand-in/deepgram.ts";

const posixOnly = describe.skipIf(process.platform === "win32");

posixOnly("calls and reading aloud on a computer that gets the voice service's key from Home", () => {
  let service: Awaited<ReturnType<typeof startDeepgramStandIn>>;
  let linked: LinkedServers;
  let home: LinkedServer;
  let laptop: LinkedServer;
  let quill: { id: string; threadId: string };

  const api = async (server: LinkedServer, method: string, path: string, body?: unknown) => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as any };
  };
  const callsQuill = async () => {
    const { status, body } = await api(home, "POST", "voice/call/start", { botId: quill.id, threadId: quill.threadId, client: "desktop" });
    if (body.call) await api(home, "POST", "voice/call/end", { callId: body.call.callId });
    return { status, trouble: body.trouble };
  };

  beforeAll(async () => {
    service = await startDeepgramStandIn();
    linked = await launchLinkedServers(["Studio PC", "Workshop PC"], { env: { ...service.env, TAKO_NO_TEST_BOTS: "1" }, wires: true });
    [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
    await api(home, "PUT", "home", { home: home.id });
    expect((await api(home, "PUT", "config", { tts: { deepgramKey: STAND_IN_KEYS.good } })).status).toBe(200);
    expect((await api(home, "PATCH", "voice/settings", { callService: "deepgram" })).status).toBe(200);
    quill = (await api(laptop, "POST", "bots", { name: "Quill" })).body.bot;
    await vi.waitFor(async () => expect(await callsQuill()).toEqual({ status: 201 }), { timeout: 45_000, interval: 500 });
  }, 120_000);

  afterAll(async () => {
    await linked?.close();
    await service?.stop();
  }, 60_000);

  const whenItHasOnlyJustStarted = async (check: () => Promise<void>) => {
    await laptop.stopKeepingTailscaleOnline();
    const catchUp = linked.wires[0]!.answerInstead(({ route }) => route === "home-pull", { status: 503, error: "Not yet." });
    try {
      await laptop.start();
      await expect.poll(async () => (await api(laptop, "GET", "devices")).body.devices, { timeout: 15_000 }).toEqual([home, laptop].map(() => expect.objectContaining({ online: true })));
      await check();
    } finally {
      catchUp();
    }
  };

  it("starts a call before that computer has caught up with Home", () => whenItHasOnlyJustStarted(async () => {
    expect(await callsQuill()).toEqual({ status: 201 });
  }), 60_000);

  it("reads aloud before that computer has caught up with Home", async () => {
    expect((await api(laptop, "PUT", "config", { tts: { provider: "deepgram", voice: "aura-2-thalia-en" } })).status).toBe(200);
    await whenItHasOnlyJustStarted(async () => {
      expect((await api(laptop, "POST", "tts/prepare", { text: "Good morning." })).body).toEqual({ ready: true, utterances: ["Good morning."] });
    });
  }, 60_000);
});
