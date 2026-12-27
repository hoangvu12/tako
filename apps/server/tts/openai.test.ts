import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppConfig } from "../config.ts";
import { describeVoice, listVoices, providerConfigured, speak, voiceReady } from "./index.ts";
vi.mock("./system-voices.ts", async (importOriginal) => ({ ...(await importOriginal<typeof import("./system-voices.ts")>()), systemVoicesAvailable: () => false }));

const KEY = "sk-proj-fixture";
const config: AppConfig = { openai: { key: KEY }, tts: { provider: "openai", voice: "marin" } };
const SOUND = Buffer.from(Int16Array.from({ length: 2_400 }, (_, at) => -at * 7).buffer);
const COMPLETED = { type: "response.done", response: { status: "completed" } };
const failedWith = (code: string) => ({ type: "response.done", response: { status: "failed", status_details: { error: { code, message: `${KEY} leaked` } } } });

let openAi: WebSocketServer;
let refusesWith: number | null;
let pieces: Buffer[];
let endsWith: object | "drops";
let asked: Array<{ address: string; key: string | undefined; session: any; response: any }>;

beforeEach(async () => {
  refusesWith = null;
  pieces = [SOUND.subarray(0, 1_001), SOUND.subarray(1_001)];
  endsWith = COMPLETED;
  asked = [];
  openAi = new WebSocketServer({ port: 0, host: "127.0.0.1", verifyClient: (_info, answer) => answer(refusesWith === null, refusesWith ?? 200, `${KEY} leaked`) });
  openAi.on("connection", (ws, { url = "", headers }) => {
    let session: unknown;
    ws.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "session.update") session = message.session;
      if (message.type !== "response.create") return;
      asked.push({ address: url, key: headers.authorization, session, response: message.response });
      for (const piece of pieces) ws.send(JSON.stringify({ type: "response.output_audio.delta", delta: piece.toString("base64") }));
      if (endsWith === "drops") ws.terminate();
      else ws.send(JSON.stringify(endsWith));
    });
  });
  await new Promise((resolve) => openAi.once("listening", resolve));
  vi.stubEnv("TAKO_OPENAI_TTS_API", `ws://127.0.0.1:${(openAi.address() as AddressInfo).port}`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const ws of openAi.clients) ws.terminate();
  await new Promise((resolve) => openAi.close(resolve));
});

const failure = async (): Promise<string> => {
  const error: unknown = await Promise.resolve(speak(config, "hi")).then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  return (error as Error).message;
};

describe("OpenAI voice", () => {
  it("reads the text word for word with the picked voice, and gives the whole sound", async () => {
    const audio = await speak(config, "Hello there", "cedar");
    expect(audio.mime).toBe("audio/wav");
    expect(Buffer.from(audio.bytes.subarray(44)).equals(SOUND)).toBe(true);
    expect(asked).toMatchObject([{
      address: "/v1/realtime?model=gpt-realtime-2.1-mini",
      key: `Bearer ${KEY}`,
      session: { instructions: expect.stringContaining("word for word"), audio: { output: { voice: "cedar", format: { type: "audio/pcm", rate: 24_000 } } } },
      response: { input: [{ content: [{ type: "input_text", text: "Hello there" }] }] },
    }]);
  });

  it.each([["fable", "ballad"], ["nova", "coral"], ["onyx", "cedar"]])("speaks for a bot saved with %s, which OpenAI no longer has, as %s, and the list says so", async (gone, instead) => {
    expect(voiceReady(config, gone)).toBe(true);
    await speak(config, "hi", gone);
    expect(asked[0]!.session.audio.output.voice).toBe(instead);
    const voices = await listVoices(config);
    expect(voices.map(({ id }) => id)).not.toContain(gone);
    expect(voices.find(({ id }) => id === instead)).toMatchObject({ standsInFor: [gone] });
  });

  it("needs the OpenAI key and a known voice", async () => {
    const noKey: AppConfig = { tts: { provider: "openai", voice: "marin" } };
    expect(providerConfigured(noKey)).toBe(false);
    expect(() => speak(noKey, "hi")).toThrow("Add an OpenAI key");
    expect(voiceReady(config)).toBe(true);
    expect(voiceReady(config, "not-a-voice")).toBe(false);
    await expect(speak(config, "hi", "not-a-voice")).rejects.toThrow("Pick an OpenAI voice");
    expect(await listVoices(noKey)).toEqual([]);
    expect(JSON.stringify(describeVoice(config))).not.toContain(KEY);
  });

  it.each([
    [401, /rejected the key/],
    [404, /can't use gpt-realtime-2\.1-mini/],
    [429, /out of credit or is making too many requests/],
    [500, /Try again later/],
  ])("says what HTTP %i means without repeating what OpenAI wrote", async (status, words) => {
    refusesWith = status;
    const said = await failure();
    expect(said).toMatch(words);
    expect(said).not.toContain(KEY);
  });

  it.each([
    ["the credit runs out", failedWith("credit_balance_exhausted"), /out of credit/],
    ["the key may not use the model", { type: "error", error: { type: "invalid_request_error", code: "model_not_found" } }, /can't use gpt-realtime-2\.1-mini/],
    ["OpenAI fails", failedWith("server_error"), /Try again later/],
    ["the line drops", "drops" as const, /check your connection/],
  ])("gives no half a sound when %s midway", async (_what, end, words) => {
    endsWith = end;
    const said = await failure();
    expect(said).toMatch(words);
    expect(said).not.toContain(KEY);
  });

  it("says so when no sound came", async () => {
    pieces = [];
    expect(await failure()).toMatch(/empty audio/);
  });
});
