import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { bestSystemVoice } from "./device-voice";
import { hostSpeaks, localSystemVoiceActive, noteHostVoice } from "./local-voice";
import { registerPhoneVoice } from "./voice-input/device";

const voices = [
  { voiceURI: "com.apple.voice.samantha", name: "Samantha", lang: "en-US" },
  { voiceURI: "com.apple.voice.daniel", name: "Daniel", lang: "en-GB" },
] as SpeechSynthesisVoice[];

afterEach(() => {
  vi.unstubAllGlobals();
  noteHostVoice(undefined);
  registerPhoneVoice(null);
});

describe("the computer's voice when the window's server has none", () => {
  const desktop = (platform: string) => vi.stubGlobal("window", {
    takoDesktop: { platform },
    SpeechSynthesisUtterance: class {},
    speechSynthesis: { getVoices: () => voices },
  });
  const silent = { configured: false, ready: false };

  it.each(["darwin", "win32"])("speaks with the %s desktop app's own voice when the server cannot", (platform) => {
    desktop(platform);
    expect(localSystemVoiceActive(silent)).toBe(true);
    // what the speaker reads once the config has come in
    noteHostVoice(silent);
    expect(localSystemVoiceActive()).toBe(true);
  });

  it("leaves speaking to a server that can, or whose computer voice stands in for a missing key", () => {
    desktop("darwin");
    expect(localSystemVoiceActive({ configured: true, ready: true })).toBe(false);
    expect(localSystemVoiceActive({ configured: false, ready: false, standIn: "system" })).toBe(false);
    // a voice picked for this bot is enough for a server with a key
    expect(localSystemVoiceActive({ configured: true, ready: false }, "voice-1")).toBe(false);
    expect(localSystemVoiceActive({ configured: true, ready: false })).toBe(true);
    // nothing is assumed before the server has said
    expect(hostSpeaks(undefined)).toBe(true);
    expect(localSystemVoiceActive()).toBe(false);
  });

  it("is never used in the desktop app on Linux, which lists no voices", () => {
    desktop("linux");
    expect(localSystemVoiceActive(silent)).toBe(false);
  });

  it("speaks with a browser's own voice when the server cannot", () => {
    vi.stubGlobal("window", { SpeechSynthesisUtterance: class {}, speechSynthesis: { getVoices: () => voices } });
    expect(localSystemVoiceActive(silent)).toBe(true);
    expect(localSystemVoiceActive({ configured: true, ready: true })).toBe(false);
  });

  it("speaks with the phone app's own voice when the server cannot, and never with its web view's", () => {
    vi.stubGlobal("window", { SpeechSynthesisUtterance: class {}, speechSynthesis: { getVoices: () => voices } });
    registerPhoneVoice({ os: "ios", secrets: { get: async () => null, set: async () => {}, remove: async () => {} } });
    expect(localSystemVoiceActive(silent)).toBe(false);
    registerPhoneVoice({ os: "ios", voice: { speak: async () => "done", stop: () => {} }, secrets: { get: async () => null, set: async () => {}, remove: async () => {} } });
    expect(localSystemVoiceActive(silent)).toBe(true);
    expect(localSystemVoiceActive({ configured: true, ready: true })).toBe(false);
  });

  it("picks the best installed voice for the language", () => {
    const installed = [
      { voiceURI: "a", name: "Samantha", lang: "en-US", localService: true, default: true },
      { voiceURI: "b", name: "Ava (Premium)", lang: "en-US", localService: true, default: false },
      { voiceURI: "c", name: "Anna", lang: "de-DE", localService: true, default: false },
    ] as SpeechSynthesisVoice[];
    expect(bestSystemVoice(installed, "en-US")?.name).toBe("Ava (Premium)");
    expect(bestSystemVoice(installed, "de-DE")?.name).toBe("Anna");
    // with no Premium or Enhanced voice, the person's own system voice beats a closer region
    const plain = [
      { voiceURI: "r", name: "Rishi", lang: "en-IN", localService: true, default: true },
      { voiceURI: "d", name: "Daniel", lang: "en-GB", localService: true, default: false },
    ] as SpeechSynthesisVoice[];
    expect(bestSystemVoice(plain, "en-GB")?.name).toBe("Rishi");
    // a better voice from another region still reads with its accent, so it never beats the person's own or the region's
    expect(bestSystemVoice([...plain, installed[1]!], "en-GB")?.name).toBe("Rishi");
    expect(bestSystemVoice([plain[1]!, installed[1]!], "en-GB")?.name).toBe("Daniel");
  });
});
