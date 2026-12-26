import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { cleanTranscript, cleanupWanted } from "./cleanup";
import { currentVoiceDevice } from "./device";
import { resolveEngine, systemEngineWhere, type VoiceDevice } from "./engines";
import { DEFAULT_VOICE_PREFS, parseVoicePrefs } from "./prefs";
import { voiceShortcut } from "./shortcut";

const mac: VoiceDevice = { kind: "desktop", os: "mac", system: "apple-speech" };
const windows: VoiceDevice = { kind: "desktop", os: "windows", system: "windows-speech" };
const iphone: VoiceDevice = { kind: "phone", os: "ios", system: "phone-native" };
const browser: VoiceDevice = { kind: "browser", system: "web-speech" };

describe("which engine listens", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("finds the desktop's own recognizer", () => {
    vi.stubGlobal("window", { takoDesktop: { platform: "win32" } });
    expect(currentVoiceDevice()).toEqual({ kind: "desktop", os: "windows", system: "windows-speech" });
  });

  it("uses the device's own recognizer by default, with no setup", () => {
    expect(resolveEngine(mac)).toEqual({ kind: "system", engine: "apple-speech" });
    expect(resolveEngine(windows)).toEqual({ kind: "system", engine: "windows-speech" });
    expect(resolveEngine(iphone)).toEqual({ kind: "system", engine: "phone-native" });
    expect(resolveEngine(browser)).toEqual({ kind: "system", engine: "web-speech" });
  });

  it("has nothing to offer where there is no recognizer", () => {
    expect(resolveEngine({ kind: "browser", system: null })).toEqual({ kind: "none", reason: "no-recognizer" });
  });

  it("listens through the server's key wherever the device has no recognizer of its own", () => {
    const linux: VoiceDevice = { kind: "desktop", os: "linux", system: "fish-audio" };
    const remote: VoiceDevice = { kind: "desktop", os: "mac", system: null };
    // Linux: available once any listening key is connected to the bot's server, nothing before
    expect(resolveEngine(linux, true)).toEqual({ kind: "system", engine: "fish-audio" });
    expect(resolveEngine(linux, false)).toEqual({ kind: "none", reason: "no-recognizer" });
    // a page from another computer cannot reach this Mac's recognizer, but the server can still hear it
    expect(resolveEngine(remote, true)).toEqual({ kind: "system", engine: "fish-audio" });
    // the Mac's own recognizer always wins over the server
    expect(resolveEngine(mac, true)).toEqual({ kind: "system", engine: "apple-speech" });
    // a phone records only through its own plugin
    expect(resolveEngine({ kind: "phone", os: "android", system: null }, true)).toEqual({ kind: "none", reason: "no-recognizer" });
  });

  it("names the device for the first-run sheet", () => {
    expect([mac, windows, iphone, browser, { kind: "phone", os: "android", system: null } as VoiceDevice].map(systemEngineWhere))
      .toEqual(["mac", "windows", "iphone", "browser", "android"]);
  });
});

describe("the clean-up pass", () => {
  const on = { cleanup: { on: true, instanceId: "claude", model: "haiku" } };
  const off = { cleanup: { on: false, instanceId: "", model: "" } };
  const said = "um so I think we should uh ship it on friday";

  it("is off by default and then never asks a model", async () => {
    expect(DEFAULT_VOICE_PREFS.cleanup.on).toBe(false);
    const request = vi.fn();
    await expect(cleanTranscript(said, off, request)).resolves.toBe(said);
    expect(request).not.toHaveBeenCalled();
  });

  it("asks the chosen connection and model when on, and uses the tidied words", async () => {
    const request = vi.fn().mockResolvedValue({ text: "I think we should ship it on Friday." });
    await expect(cleanTranscript(said, on, request)).resolves.toBe("I think we should ship it on Friday.");
    expect(request).toHaveBeenCalledWith({ text: said, instanceId: "claude", model: "haiku" }, undefined);
  });

  it("keeps the heard words when the model fails, answers nothing, or rewrites far beyond them", async () => {
    await expect(cleanTranscript(said, on, vi.fn().mockRejectedValue(new Error("offline")))).resolves.toBe(said);
    await expect(cleanTranscript(said, on, vi.fn().mockResolvedValue({ text: "  " }))).resolves.toBe(said);
    await expect(cleanTranscript(said, on, vi.fn().mockResolvedValue({ text: "Sure! ".repeat(40) }))).resolves.toBe(said);
  });

  it("skips words too short to tidy", () => {
    expect(cleanupWanted(on, "yes")).toBe(false);
    expect(cleanupWanted(on, said)).toBe(true);
  });
});

describe("stored voice settings", () => {
  it("reads a damaged document as the defaults", () => {
    expect(parseVoicePrefs(null)).toEqual(DEFAULT_VOICE_PREFS);
    expect(parseVoicePrefs({ engine: "wispr", language: "not a tag!", cleanup: { on: "yes" }, models: { openai: 4, nope: "x" } })).toEqual(DEFAULT_VOICE_PREFS);
  });

  it("keeps valid choices", () => {
    const read = parseVoicePrefs({ engine: "elevenlabs", language: "pt-BR", realtime: false, models: { elevenlabs: "scribe_v2" }, cleanup: { on: true, instanceId: "a", model: "b" }, firstRunSeen: true });
    expect(read).toMatchObject({ engine: "elevenlabs", language: "pt-BR", realtime: false, models: { elevenlabs: "scribe_v2" }, cleanup: { on: true, instanceId: "a", model: "b" }, firstRunSeen: true });
  });
});

describe("the voice shortcut", () => {
  const press = (init: Partial<KeyboardEvent>) => ({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, key: "d", code: "KeyD", repeat: false, ...init });
  it("is ⌘D on a Mac and Ctrl+D elsewhere", () => {
    expect(voiceShortcut(press({ metaKey: true }), true)).toBe(true);
    expect(voiceShortcut(press({ ctrlKey: true }), true)).toBe(false);
    expect(voiceShortcut(press({ ctrlKey: true }), false)).toBe(true);
    expect(voiceShortcut(press({ ctrlKey: true, repeat: true }), false)).toBe(false);
    expect(voiceShortcut(press({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
  });
});
