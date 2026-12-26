import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { DEFAULT_VOICE_PREFS } from "./prefs";
import { providerReady, providerRunsOn, resolveEngine, type VoiceDevice } from "./engines";
import { transcribeHere } from "./local-hearing";

const mac: VoiceDevice = { kind: "desktop", os: "mac", system: "apple-speech", providers: true, ownServer: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => { vi.unstubAllGlobals(); });

describe("speech-to-text on this computer", () => {
  it("runs only in the desktop app on its own server, with nothing to set up first", () => {
    expect(providerRunsOn("local", mac)).toBe(true);
    expect(providerRunsOn("local", { ...mac, ownServer: false })).toBe(false);
    expect(providerRunsOn("local", { kind: "phone", os: "ios", system: "phone-native", providers: true })).toBe(false);
    expect(providerRunsOn("local", { kind: "browser", system: "web-speech", providers: false })).toBe(false);
    expect(providerReady("local", DEFAULT_VOICE_PREFS, {})).toBe(true);
    expect(resolveEngine({ ...DEFAULT_VOICE_PREFS, engine: "local" }, mac, {})).toEqual({ kind: "provider", provider: "local" });
  });

  it("Soniox needs its key like the other services", () => {
    expect(providerReady("soniox", DEFAULT_VOICE_PREFS, {})).toBe(false);
    expect(resolveEngine({ ...DEFAULT_VOICE_PREFS, engine: "soniox" }, mac, { soniox: true })).toEqual({ kind: "provider", provider: "soniox" });
  });

  it("sends each piece to this computer's server, and a model not downloaded yet says where to get it", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const answers = [json({ text: " hello world " }), json({ error: "getting ready" }, 409)];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { calls.push([url, init]); return answers.shift()!; });
    const wav = new Uint8Array([1, 2, 3]);
    await expect(transcribeHere(wav, new AbortController().signal)).resolves.toBe("hello world");
    expect(calls[0]![0]).toBe("/api/voice/local/transcribe");
    expect(calls[0]![1]?.headers).toEqual({ "content-type": "audio/wav" });
    expect(calls[0]![1]?.body).toBe(wav);
    await expect(transcribeHere(wav, new AbortController().signal)).rejects.toMatchObject({ reason: "not-set-up" });
  });
});
