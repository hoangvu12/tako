import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import type { SpeakingId } from "../../../packages/shared/voice-presets.ts";
import type { VoicesInUse } from "../../../packages/shared/wire.ts";
import { json, readBody } from "../harness/http.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { launchRestartableServer, type RestartableServer } from "../testing/restartable-server.ts";
import { createSpeakingServices } from "../voice/speaking/registry.ts";
import { STAND_IN_KEYS } from "../voice/stand-in/call.ts";
import { startSpeakingStandIn, type SpeakingStandIn } from "../voice/stand-in/speaking.ts";
import type { RouteContext } from "./table.ts";
import { createVoiceSampleRoute } from "./voice-samples.ts";

const SOUND = Buffer.from(Int16Array.from({ length: 4_800 }, (_, at) => at * 5 - 9_000).buffer);
const WAV_HEADER = 44;
const ENGLISH = "Hi, this is how I sound on a call.";

let standIn: SpeakingStandIn;
const press = async (url: string, voice: string, signal?: AbortSignal) => {
  const answer = await fetch(`${url}/api/voice/samples`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice }), signal });
  return { status: answer.status, type: answer.headers.get("content-type"), body: Buffer.from(await answer.arrayBuffer()) };
};

describe("a voice says its sentence", () => {
  let dir: string, servers: Server[];

  beforeEach(async () => {
    standIn = await startSpeakingStandIn();
    standIn.sound = [SOUND.subarray(0, 3_001), SOUND.subarray(3_001)];
    dir = mkdtempSync(join(tmpdir(), "tako-voice-samples-"));
    servers = [];
  });
  afterEach(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((closed) => server.close(closed));
    }
    await standIn.stop();
    await removeTempDir(dir);
  });

  const serverFor = async (id: SpeakingId, { key = STAND_IN_KEYS.good, model }: { key?: string; model?: string } = {}): Promise<string> => {
    const part = createSpeakingServices(standIn.env).find((one) => one.id === id)!;
    const route = createVoiceSampleRoute({ keptIn: () => dir, says: () => key ? { part, key, model } : undefined, saysHere: async () => undefined, hasThread: () => false });
    const server = createServer((req, res) => void route({ req, res, path: req.url!, method: req.method!, json, readBody } as RouteContext));
    servers.push(server);
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  it.each([
    ["elevenlabs", "adam", ENGLISH],
    ["deepgram", "flux-alexis-en", ENGLISH],
    ["deepgram", "flux-sven-de", "Hallo, so klinge ich in einem Anruf."],
    ["openai", "cedar", ENGLISH],
    ["gemini", "Puck", ENGLISH],
    ["xai", "ara", ENGLISH],
  ] as const)("%s says it with %s once, and a second press asks nobody, also after a restart", async (id, voice, text) => {
    const first = await press(await serverFor(id), voice);
    expect([first.status, first.type]).toEqual([200, "audio/wav"]);
    const heard = first.body.subarray(WAV_HEADER);
    expect(heard.length).toBe(SOUND.length);
    for (let at = 0; at < SOUND.length; at += 2) expect(Math.abs(heard.readInt16LE(at) - SOUND.readInt16LE(at))).toBeLessThanOrEqual(1);
    expect(standIn.asked).toMatchObject([{ text, ...(id === "deepgram" ? { model: voice } : { voice }) }]);
    const again = await press(await serverFor(id), voice);
    expect(again.body.equals(first.body)).toBe(true);
    expect(standIn.asked).toHaveLength(1);
  });

  it("keeps one for each voice and each model", async () => {
    for (const model of ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]) {
      const url = await serverFor("gemini", { model });
      for (const voice of ["Puck", "Kore", "Puck"]) expect((await press(url, voice)).status).toBe(200);
    }
    expect(standIn.asked.map(({ model, voice }) => `${model} ${voice}`)).toEqual([
      "gemini-3.8-flash-lite-tts Puck", "gemini-3.8-flash-lite-tts Kore", "gemini-3.8-flash-tts Puck", "gemini-3.8-flash-tts Kore",
    ]);
  });

  it("asks once for two presses at the same time, and goes on for one when the other leaves", async () => {
    let letGo = () => {};
    standIn.holdsTheRest = new Promise((resolve) => { letGo = resolve; });
    const url = await serverFor("deepgram"), leaves = new AbortController();
    const left = press(url, "flux-alexis-en", leaves.signal).catch(() => "left"), stays = press(url, "flux-alexis-en");
    await expect.poll(() => standIn.piecesSent).toBe(1);
    leaves.abort();
    expect(await left).toBe("left");
    letGo();
    expect((await stays).status).toBe(200);
    expect(standIn.asked).toHaveLength(1);
  });

  it("stops asking when nobody waits any more, keeps nothing of it, and says it whole the next time", async () => {
    standIn.holdsTheRest = new Promise(() => {});
    const url = await serverFor("deepgram"), leaves = new AbortController();
    const left = press(url, "flux-alexis-en", leaves.signal).catch(() => "left");
    await expect.poll(() => standIn.piecesSent).toBe(1);
    leaves.abort();
    await left;
    await expect.poll(() => standIn.open).toBe(0);
    standIn.holdsTheRest = null;
    expect((await press(url, "flux-alexis-en")).body.length).toBe(WAV_HEADER + SOUND.length);
    expect(standIn.asked).toHaveLength(2);
  });

  it.each(["elevenlabs", "deepgram", "openai", "gemini", "xai"] as const)("fails with %s when the key is refused, and works once the key is right", async (id) => {
    const voice = { elevenlabs: "adam", deepgram: "flux-alexis-en", openai: "cedar", gemini: "Puck", xai: "ara" }[id];
    const refused = await press(await serverFor(id, { key: "wrong" }), voice);
    expect([refused.status, JSON.parse(String(refused.body)).trouble]).toEqual([502, "key"]);
    expect((await press(await serverFor(id), voice)).status).toBe(200);
  });

  it("fails when the service never answers", async () => {
    standIn.firstSoundAfterMs = 60_000;
    expect((await press(await serverFor("deepgram"), "flux-alexis-en")).status).toBe(502);
    await expect.poll(() => standIn.open).toBe(0);
  }, 25_000);

  it("asks nobody without a key, or for a voice that only speaks in calls", async () => {
    expect((await press(await serverFor("openai", { key: "" }), "cedar")).status).toBe(409);
    expect((await press(await serverFor("openai"), "gleam")).status).toBe(404);
    expect(standIn.asked).toEqual([]);
  });
});

describe("the voices of the service calls use", () => {
  let server: RestartableServer;
  beforeAll(async () => {
    standIn = await startSpeakingStandIn();
    standIn.sound = [SOUND];
    server = await launchRestartableServer({ env: { ...standIn.env, TAKO_NO_TEST_BOTS: "1", TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good, TAKO_GEMINI_API_KEY: STAND_IN_KEYS.good, TAKO_OPENAI_API_KEY: STAND_IN_KEYS.good, TAKO_XAI_VOICE_API: `${standIn.env.TAKO_SPEAKING_API}/xai/v1` } });
  }, 60_000);
  afterAll(async () => {
    await server?.close();
    await standIn?.stop();
  }, 30_000);

  const send = async (method: string, path: string, body: unknown) => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(answer.status, await answer.text()).toBe(200);
  };
  const inUse = async (id: string): Promise<VoicesInUse> => {
    await send("PUT", "voice/presets/in-use", { id });
    return (await (await fetch(`${server.url}/api/voice/presets/in-use/voices`)).json() as { inUse: VoicesInUse }).inUse;
  };

  it("can be heard with a key only, are asked nothing when listed, and OpenAI's call-only ones cannot be", async () => {
    expect((await inUse("xai")).voices).toEqual([]);
    expect((await press(server.url, "ara")).status).toBe(409);
    await send("PUT", "config", { xai: { key: STAND_IN_KEYS.good } });
    for (const [id, count] of [["deepgram", undefined], ["gemini", 30], ["xai", 2]] as const) {
      const { voices } = await inUse(id);
      expect(voices.length).toBeGreaterThan(0);
      if (count) expect(voices).toHaveLength(count);
      expect(voices.filter(({ canSaySample }) => !canSaySample)).toEqual([]);
    }
    const openAi = (await inUse("openai")).voices;
    expect(openAi.filter(({ canSaySample }) => canSaySample).map(({ id }) => id)).toEqual(["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"]);
    expect(openAi.length).toBeGreaterThan(10);
    expect(standIn.asked).toEqual([]);
  }, 30_000);

  it("are heard through the app, and still without asking after it was restarted", async () => {
    await inUse("gemini");
    const first = await press(server.url, "Puck");
    expect(first.status).toBe(200);
    await server.stop();
    await server.start();
    expect((await press(server.url, "Puck")).body.equals(first.body)).toBe(true);
    expect(standIn.asked).toHaveLength(1);
  }, 60_000);
});
