import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DictationFrame } from "../../../../packages/shared/voice-dictation.ts";
import { VOICE_LANGUAGE_CODES } from "../../../../packages/shared/voice-chat.ts";
import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import { json, readBody } from "../../harness/http.ts";
import type { RequestAuth } from "../../request-auth.ts";
import { dispatchRoutes } from "../../routes/table.ts";
import { createUpgrades } from "../../routes/upgrades.ts";
import { ASSEMBLYAI_LANGUAGES, baseLanguage, ISO_639_1, NOVA_3_LANGUAGES, SARVAM_LANGUAGES, SCRIBE_LANGUAGES, SONIOX_LANGUAGES } from "../languages.ts";
import { readPickedLists } from "../models.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import type { DictationService } from "./contract.ts";
import { createDictationServices } from "./registry.ts";
import { createDictationRoute, type DictationRouteDeps } from "./route.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";

const LIVE = ["deepgram", "elevenlabs", "openai", "assemblyai"] as const satisfies readonly DictationServiceId[];
const AT_PAUSES = ["groq", "sarvam", "soniox", "own-server", "local"] as const satisfies readonly DictationServiceId[];
const ALL_WITH_KEYS = [...LIVE, "groq", "sarvam", "soniox", "own-server"] as const;
const LANGUAGE_SENT: Record<(typeof ALL_WITH_KEYS)[number], { published: readonly string[]; auto?: string; in(asked: Record<string, any>): string | undefined }> = {
  deepgram: { published: NOVA_3_LANGUAGES, auto: "multi", in: ({ query }) => query.get("language") },
  elevenlabs: { published: SCRIBE_LANGUAGES, in: ({ query }) => query.get("language_code") ?? undefined },
  openai: { published: ISO_639_1, in: ({ session }) => session.audio.input.transcription.languages?.[0] },
  assemblyai: { published: ASSEMBLYAI_LANGUAGES, in: ({ query }) => JSON.parse(query.get("language_codes") ?? "[]")[0] },
  groq: { published: ISO_639_1, in: ({ language }) => language },
  sarvam: { published: SARVAM_LANGUAGES, auto: "unknown", in: ({ language_code }) => language_code },
  soniox: { published: SONIOX_LANGUAGES, in: ({ language_hints }) => language_hints?.[0] },
  "own-server": { published: ISO_639_1, in: ({ language }) => language },
};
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

function serviceNamed(id: DictationServiceId) {
  return createDictationServices({
    ownServer: () => ({ url: `${standIn.url}/own/`, model: "" }), env: { TAKO_DICTATION_API: standIn.url },
    hearing: { engine: { transcribe: async () => standIn.script.shift() ?? "" }, peel: { transcribe: async (_samples, words = []) => `Peel heard ${words.join(" and ")}.` } },
  }).find((one) => one.id === id)!;
}

async function dictate(id: DictationServiceId, { listRead = false, key = STAND_IN_KEYS.good as string, language = "auto", vocabulary = [] as string[], personWroteWords = false, picked = undefined as string | undefined } = {}) {
  const service = serviceNamed(id);
  if (listRead) await service.models!.read(key, AbortSignal.timeout(5_000));
  return take(await pageAt(() => ({ service, key, language, vocabulary, personWroteWords, picked })));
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
  it("sends an own server its own key with its own address, whatever key came with the take", async () => {
    let server = { url: `${standIn.url}/own/`, model: "", key: STAND_IN_KEYS.good as string };
    const service = createDictationServices({ ownServer: () => server, env: {}, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } } }).find(({ id }) => id === "own-server")!;
    const tried = () => service.tryOut!({ key: STAND_IN_KEYS.good, language: "auto", vocabulary: [], personWroteWords: false }, AbortSignal.timeout(5_000));
    await tried();
    server = { ...server, key: "a-wrong-key" };
    await expect(tried()).rejects.toMatchObject({ name: "CallRefused", why: "refused" });
  });

  it.each(["groq", "sarvam", "soniox", "own-server"] as const)("tells before anything is spoken through %s that its key is refused or its credit used up, without sending any sound", async (id) => {
    const tried = (key: string) => serviceNamed(id).tryOut!({ key, language: "auto", vocabulary: [], personWroteWords: false }, AbortSignal.timeout(5_000));
    await tried(STAND_IN_KEYS.good);
    await expect(tried("a-wrong-key")).rejects.toMatchObject({ name: "CallRefused", why: "refused" });
    await expect(tried(STAND_IN_KEYS.empty)).rejects.toMatchObject({ name: "CallRefused", why: "allowance" });
    expect(standIn.asked).toEqual([]);
  });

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
    ["assemblyai", (asked: Record<string, any>) => [asked.query.get("language_codes"), asked.query.get("keyterms_prompt")], ["[\"pt\"]", "[\"Nova\"]"]],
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

  it.each(ALL_WITH_KEYS)("sends %s every language Tako offers as its own list writes it", async (id) => {
    const service = serviceNamed(id), { published, auto, in: sentIn } = LANGUAGE_SENT[id], wrong: string[] = [];
    for (const language of VOICE_LANGUAGE_CODES) {
      standIn.script.push("Hello there.");
      const text = await new Promise<string>((resolve, reject) => {
        service.open({ key: STAND_IN_KEYS.good, language, vocabulary: [], personWroteWords: false }, (event) => {
          if (event.type === "done") resolve(event.text);
          if (event.type === "failed") reject(new Error(`${language}: ${event.why}`));
        }, AbortSignal.timeout(5_000)).then((line) => {
          line.sound(new Uint8Array(Int16Array.from({ length: 9_600 }, (_, at) => Math.sin(at / 8) * 9_000).buffer));
          line.finish();
        }, (error) => reject(new Error(`${language}: ${error.message}`)));
      }).catch((error: Error) => error.message);
      const sent = sentIn(standIn.asked.at(-1)!), base = baseLanguage(language);
      const right = language === "auto" || !published.some((code) => baseLanguage(code) === base) ? sent === auto : sent !== undefined && published.includes(sent) && baseLanguage(sent) === base;
      if (!right || text !== "Hello there.") wrong.push(`${language} went as ${sent}: ${text}`);
    }
    expect(wrong).toEqual([]);
  }, 30_000);

  const queryOf = (...names: string[]) => (asked: Record<string, any>) => names.map((name) => asked.query.getAll(name));
  const transcription = (asked: Record<string, any>) => asked.session.audio.input.transcription;
  it.each<[DictationServiceId, string, (asked: Record<string, any>) => unknown, unknown, unknown, boolean]>([
    ["deepgram", "nova-3-medical", queryOf("model", "language", "keyterm"), [["nova-3"], ["multi"], ["Nova"]], [["nova-3-medical"], ["en"], ["Nova"]], true],
    ["deepgram", "nova-2-general", queryOf("model", "language", "keyterm"), [["nova-3"], ["multi"], ["Nova"]], [["nova-2-general"], ["multi"], []], false],
    ["elevenlabs", "scribe_v3_live", queryOf("model_id", "keyterms"), [["scribe_v2_realtime"], ["Nova"]], [["scribe_v3_live"], ["Nova"]], true],
    ["openai", "gpt-transcribe", transcription, { model: "gpt-live-transcribe", delay: "low", keywords: ["Nova"] }, { model: "gpt-transcribe", keywords: ["Nova"] }, true],
    ["openai", "gpt-realtime-whisper", transcription, { model: "gpt-live-transcribe", delay: "low", keywords: ["Nova"] }, { model: "gpt-realtime-whisper", delay: "low" }, false],
  ])("asks %s for the picked model, %s, with what that model takes, and for the recommended one without a pick or once it is gone", async (id, picked, told, recommended, chosen, takesWords) => {
    for (const [pick, expected] of [[undefined, recommended], [picked, chosen], ["a-model-of-last-year", recommended]] as const) {
      const page = await dictate(id, { listRead: true, picked: pick, vocabulary: ["Nova"], personWroteWords: true });
      await page.sees(() => page.frames).toEqual([{ type: "open" }]);
      expect(told(standIn.asked.at(-1)!), String(pick)).toEqual(expected);
    }
    expect(serviceNamed(id).takesVocabulary(picked)).toBe(takesWords);
  });

  it.each([["deepgram", "nova-3-medical", "Nova-3 Medical"], ["elevenlabs", "scribe_v3_live", "Scribe v3 Live"], ["openai", "gpt-transcribe", "GPT Transcribe"]] as const)("names the model when %s lists it and still refuses it", async (id, picked, name) => {
    standIn.listedButRefused.add(picked);
    const page = await dictate(id, { listRead: true, picked });
    await page.sees(() => page.frames).toEqual([{ type: "failed", why: "service", refusedModel: { service: id, use: "hearing", id: picked, name } }]);
  });

  it("hears with Peel when that is picked, with the words to know, which Moonshine does not take", async () => {
    const heardWith = async (picked: string) => {
      standIn.script.push("Moonshine heard.");
      const page = await dictate("local", { picked, vocabulary: ["Nova", "Quill"] });
      page.speaks();
      page.finish();
      await page.sees(() => page.frames.at(-1)?.type).toBe("done");
      return page.frames.at(-1);
    };
    expect(await heardWith("peel")).toEqual({ type: "done", text: "Peel heard Nova and Quill." });
    expect(await heardWith("moonshine")).toEqual({ type: "done", text: "Moonshine heard." });
    expect(["peel", "moonshine", "tinyasr", undefined].map((picked) => serviceNamed("local").takesVocabulary(picked))).toEqual([true, false, false, false]);
  });

  it("names the picked model when it does not hear the person's language", async () => {
    const page = await dictate("deepgram", { picked: "nova-3-medical", language: "vi" });
    await page.sees(() => page.frames.at(-1)).toMatchObject({ type: "failed", refusedModel: { id: "nova-3-medical" } });
  });

  it.each([false, "never-answers"] as const)("starts at once with the picked model while Deepgram's list does not come (%s)", async (lists) => {
    standIn.deepgramListsModels = lists;
    const page = await dictate("deepgram", { picked: "nova-3-medical", language: "en" });
    await page.sees(() => page.frames, 2_000).toEqual([{ type: "open" }]);
    expect(standIn.asked[0]!.query.get("model")).toBe("nova-3-medical");
  });

  it("knows a picked model's languages from the list read when the server started", async () => {
    const service = serviceNamed("deepgram"), key = STAND_IN_KEYS.good;
    readPickedLists({ services: [{ id: "deepgram", models: {} }], dictation: [service], key: () => key, picks: () => ({ hearing: "nova-3-medical" }) });
    await expect.poll(() => service.models!.lastReadOrAsIs("nova-3-medical", key)).toHaveProperty("languages");
    const page = await take(await pageAt(() => ({ service, key, language: "auto", vocabulary: [], personWroteWords: false, picked: "nova-3-medical" })));
    await page.sees(() => page.frames).toEqual([{ type: "open" }]);
    expect(standIn.asked[0]!.query.get("language")).toBe("en");
  });

  it("sends Deepgram, which bills extra for them, no names the person did not write", async () => {
    const page = await dictate("deepgram", { vocabulary: ["Nova"] });
    await page.sees(() => page.frames).toEqual([{ type: "open" }]);
    expect(standIn.asked[0]!.query.has("keyterm")).toBe(false);
  });

  it.each([["es-MX", "es-419"], ["es-ES", "es"], ["zh-CN", "zh-CN"]])("asks Deepgram for %s as %s", async (language, form) => {
    const page = await dictate("deepgram", { language });
    await page.sees(() => page.frames).toEqual([{ type: "open" }]);
    expect(standIn.asked[0]!.query.get("language")).toBe(form);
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

it("waits after stop for as long as words still come, and brings the whole take", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stops.push(() => void vi.useRealTimers());
  let say: Parameters<DictationService["open"]>[1] = () => {}, isStopped = false;
  const slow: DictationService = {
    id: "local", words: "live", takesVocabulary: () => false,
    open: async (_input, on) => {
      say = on;
      return { sound: () => {}, finish: () => { isStopped = true; }, cancel: () => {} };
    },
  };
  const page = await take(await pageAt(() => ({ service: slow, key: "", language: "auto", vocabulary: [], personWroteWords: false })));
  await page.sees(() => page.frames).toEqual([{ type: "open" }]);
  page.finish();
  await page.sees(() => isStopped).toBe(true);
  for (const loose of ["Gọi", "Gọi cho", "Gọi cho tôi"]) {
    vi.advanceTimersByTime(6_000);
    say({ type: "words", settled: "", loose });
  }
  say({ type: "done", text: "Gọi cho tôi lúc chín giờ." });
  await page.sees(() => page.frames.at(-1)).toEqual({ type: "done", text: "Gọi cho tôi lúc chín giờ." });
});
