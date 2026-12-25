import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { DictationFrame } from "../../../../packages/shared/voice-dictation.ts";
import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import { json, readBody } from "../../harness/http.ts";
import { ModelStore } from "../../local-voice/models.ts";
import type { RequestAuth } from "../../request-auth.ts";
import { dispatchRoutes } from "../../routes/table.ts";
import { createUpgrades } from "../../routes/upgrades.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { createDictationServices } from "./registry.ts";
import { createDictationRoute, type DictationRouteDeps } from "./route.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";

const LIVE = ["deepgram", "elevenlabs", "openai", "assemblyai"] as const satisfies readonly DictationServiceId[];
const AT_PAUSES = ["groq", "sarvam", "soniox", "own-server", "local"] as const satisfies readonly DictationServiceId[];
const ALL_WITH_KEYS = [...LIVE, "groq", "sarvam", "soniox", "own-server"] as const;
const PIECE_MS = 100;
const WITHOUT_GIVING_UP_MS = 6_000;

let standIn: DictationStandIn;
const stops: Array<() => Promise<unknown> | void> = [];
beforeEach(async () => {
  standIn = await startDictationStandIn();
  stops.push(() => standIn.stop());
});
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

async function pageAt(now: DictationRouteDeps["now"]): Promise<string> {
  const upgrades = createUpgrades(), routes = [createDictationRoute({ upgrades, now })];
  const handle: Parameters<typeof upgrades.attach>[1] = async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth, json, readBody })) json(res, 404, {});
  };
  const server = createServer((req, res) => void handle(req, res));
  upgrades.attach(server, handle);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  stops.push(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/voice/dictation`;
}

async function take(url: string) {
  const socket = new WebSocket(url.replace("http", "ws"), { origin: new URL(url).origin });
  stops.push(() => socket.terminate());
  const frames: DictationFrame[] = [];
  socket.on("message", (data) => frames.push(JSON.parse(String(data)) as DictationFrame));
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve).once("error", reject); });
  const sound = (level: number, ms: number) => {
    for (let sent = 0; sent < ms; sent += PIECE_MS) socket.send(Buffer.from(Int16Array.from({ length: PIECE_MS * 16 }, (_, at) => Math.sin(at / 8) * level).buffer));
  };
  return {
    socket, frames,
    speaks: (ms = 600) => sound(9_000, ms), isQuiet: (ms = 800) => sound(0, ms),
    finish: () => socket.send(JSON.stringify({ type: "finish" })),
    sees: <T>(look: () => T, timeout = WITHOUT_GIVING_UP_MS) => expect.poll(look, { timeout, interval: 20 }),
  };
}

function dictate(id: DictationServiceId, { key = STAND_IN_KEYS.good as string, language = "auto", vocabulary = [] as string[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tako-dictation-")), models = new ModelStore({ dir, files: [] });
  stops.push(() => removeTempDir(dir));
  const service = createDictationServices({
    ownServer: () => ({ url: `${standIn.url}/own/`, model: "" }), env: { TAKO_DICTATION_API: standIn.url },
    hearing: { models, parakeet: models, engine: { transcribe: async () => standIn.script.shift() ?? "" } },
  }).find((one) => one.id === id)!;
  return pageAt(() => ({ service, key, language, vocabulary })).then(take);
}

describe.each(LIVE)("dictation through %s", (id) => {
  it("shows words while they are spoken, settles them at a pause, and brings the last ones after stop", async () => {
    standIn.script.push("Hello there.", "How are you?");
    const page = await dictate(id);
    page.speaks();
    await page.sees(() => page.frames).toEqual([{ type: "open" }, { type: "words", settled: "", loose: "Hello" }]);
    page.isQuiet();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "words", settled: "Hello there.", loose: "" });
    page.speaks();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "words", settled: "Hello there.", loose: "How ar" });
    page.finish();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "done", text: "Hello there. How are you?" });
    await page.sees(() => standIn.open).toBe(0);
  });

  it("tells a dropped line, and lets go of the service when the page leaves", async () => {
    standIn.script.push("Hello there.");
    const page = await dictate(id);
    await page.sees(() => page.frames).toEqual([{ type: "open" }]);
    standIn.drop();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "failed", why: "network" });
    const left = await dictate(id);
    await left.sees(() => standIn.open).toBe(1);
    left.socket.close();
    await left.sees(() => standIn.open).toBe(0);
  });
});

describe.each(AT_PAUSES)("dictation through %s", (id) => {
  it("brings the words at each pause, and the last ones after stop", async () => {
    standIn.script.push("Hello there.", "How are you?");
    const page = await dictate(id);
    page.speaks();
    page.isQuiet();
    await page.sees(() => page.frames).toEqual([{ type: "open" }, { type: "words", settled: "Hello there.", loose: "" }]);
    page.speaks();
    page.finish();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "done", text: "Hello there. How are you?" });
    await page.sees(() => [...standIn.kept]).toEqual([]);
  });

  it("ends a take nobody spoke in with no words", async () => {
    const page = await dictate(id);
    page.isQuiet();
    page.finish();
    await page.sees(() => page.frames).toEqual([{ type: "open" }, { type: "done", text: "" }]);
  });
});

describe("dictation", () => {
  it.each([
    ["insufficient_audio_activity", { type: "done", text: "Hello there." }],
    ["quota_exceeded", { type: "failed", why: "allowance" }],
  ])("ends an ElevenLabs take answered with %s after stop", async (answer, last) => {
    standIn.script.push("Hello there.");
    standIn.elevenLabsEndsWith = answer;
    const page = await dictate("elevenlabs");
    page.speaks();
    page.isQuiet();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "words", settled: "Hello there.", loose: "" });
    page.finish();
    await page.sees(() => page.frames.at(-1)).toEqual(last);
  });

  it.each(ALL_WITH_KEYS.flatMap((id) => [[id, "refused", "a-wrong-key"], [id, "allowance", STAND_IN_KEYS.empty]] as const))("through %s tells a key that is %s", async (id, why, key) => {
    const page = await dictate(id, { key });
    page.speaks();
    page.isQuiet();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "failed", why });
  });

  it.each([
    ["elevenlabs", (asked: Record<string, any>) => [asked.query.get("language_code"), asked.query.get("keyterms")], ["pt", "Nova"]],
    ["openai", (asked: Record<string, any>) => [asked.session.audio.input.transcription.languages, asked.session.audio.input.transcription.keywords], [["pt"], ["Nova"]]],
    ["deepgram", (asked: Record<string, any>) => asked.query.get("language"), "pt-BR"],
    ["assemblyai", (asked: Record<string, any>) => asked.query.get("keyterms_prompt"), "[\"Nova\"]"],
    ["groq", ({ language, prompt }: Record<string, any>) => [language, prompt], ["pt", "Nova."]],
    ["sarvam", (asked: Record<string, any>) => asked.language_code, "unknown"],
  ] as const)("tells %s the language and the names it can use", async (id, told, expected) => {
    standIn.script.push("Hello there.");
    const page = await dictate(id, { language: "pt-BR", vocabulary: ["Nova"] });
    page.speaks();
    page.finish();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "done", text: "Hello there." });
    expect(told(standIn.asked[0]!)).toEqual(expected);
  });

  it("puts no space between Chinese sentences", async () => {
    standIn.script.push("你好。", "今天天气很好。");
    const page = await dictate("deepgram");
    page.speaks();
    page.isQuiet();
    page.speaks();
    page.finish();
    await page.sees(() => page.frames.at(-1)).toEqual({ type: "done", text: "你好。今天天气很好。" });
  });

  it("keeps the words so far when the service never sends the last ones", async () => {
    standIn.script.push("Hello there.");
    const page = await dictate("elevenlabs");
    page.speaks();
    page.isQuiet();
    await page.sees(() => page.frames.at(-1)).toMatchObject({ settled: "Hello there." });
    standIn.mute = true;
    page.finish();
    await page.sees(() => page.frames.at(-1), 12_000).toEqual({ type: "done", text: "Hello there." });
  }, 15_000);

  it("says what is wrong before asking a service that has no key, and opens for nobody when none is picked", async () => {
    const page = await take(await pageAt(() => ({ trouble: "refused" })));
    await page.sees(() => page.frames).toEqual([{ type: "failed", why: "refused" }]);
    await expect(take(await pageAt(() => null))).rejects.toThrow(/409/);
  });

  it("gives no other website the microphone's socket", async () => {
    const url = await pageAt(() => ({ trouble: "refused" }));
    const other = new WebSocket(url.replace("http", "ws"), { origin: "https://elsewhere.example" });
    await expect(new Promise((resolve, reject) => { other.once("open", resolve).once("error", reject); })).rejects.toThrow(/403/);
  });
});
