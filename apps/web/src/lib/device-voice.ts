import { phoneVoice } from "./voice-input/device";

export type DeviceSpeakResult = "done" | "stopped" | "failed";

export interface DeviceSpeakOptions {
  language?: string;
  rate?: number;
  onStart?: () => void;
}

export interface DeviceSpeaker {
  speak(text: string, options?: DeviceSpeakOptions): Promise<DeviceSpeakResult>;
  stop(): void;
}

// Chrome cuts an utterance off around 15 s, and this many characters take about 13 s
const CHUNK_CHARS = 180;

export function speakableChunks(text: string, language?: string): string[] {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) return [];
  let sentences: string[];
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter) {
    sentences = [...new Segmenter(language, { granularity: "sentence" }).segment(value)].map((part) => part.segment.trim());
  } else {
    sentences = value.match(/[^.!?。！？]+[.!?。！？]*["')\]]*\s*/g)?.map((part) => part.trim()) ?? [value];
  }
  const out: string[] = [];
  for (const sentence of sentences.filter(Boolean)) {
    let rest = sentence;
    while (rest.length > CHUNK_CHARS) {
      const window = rest.slice(0, CHUNK_CHARS);
      const cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(": "));
      const at = cut > CHUNK_CHARS / 3 ? cut + 1 : window.lastIndexOf(" ") > CHUNK_CHARS / 3 ? window.lastIndexOf(" ") : CHUNK_CHARS;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|eddy|flo|good news|grandma|grandpa|hysterical|jester|organ|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox|pipe organ)\b/i;

export function bestSystemVoice(voices: readonly SpeechSynthesisVoice[], language = globalThis.navigator?.language ?? "en-US"): SpeechSynthesisVoice | null {
  const wanted = language.replace("_", "-").toLowerCase();
  const base = wanted.split("-")[0]!;
  const langOf = (voice: SpeechSynthesisVoice) => voice.lang.replace("_", "-").toLowerCase();
  const regionOf = (tag: string) => tag.split("-").find((part, index) => index > 0 && /^[a-z]{2}$|^\d{3}$/.test(part)) ?? "";
  const device = (globalThis.navigator?.language ?? "").replace("_", "-").toLowerCase();
  const region = regionOf(wanted) || (device.split("-")[0] === base ? regionOf(device) : "");
  const usable = voices.filter((voice) => !NOVELTY.test(voice.name));
  const matching = usable.filter((voice) => langOf(voice).startsWith(base));
  const pool = matching.length ? matching : usable.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
  const score = (voice: SpeechSynthesisVoice) =>
    (/premium/i.test(voice.name) ? 40 : 0) + (/natural/i.test(voice.name) ? 35 : 0) + (/enhanced/i.test(voice.name) ? 30 : 0)
    + (/siri/i.test(voice.name) ? 20 : 0) + (/^google/i.test(voice.name) ? 10 : 0)
    + (voice.default ? 8 : 0) + ((region && regionOf(langOf(voice)) === region) || voice.default ? 1000 : 0) + (voice.localService ? 2 : 0);
  return [...pool].sort((a, b) => score(b) - score(a))[0] ?? null;
}

function synth(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  return typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance !== "undefined" ? window.speechSynthesis : null;
}

// Chrome lists a page's voices late
type VoiceList = "unknown" | "some" | "none";
let voiceList: VoiceList = "unknown";
let watched: SpeechSynthesis | null = null;
const listWatchers = new Set<() => void>();
const VOICES_WAIT_MS = 2_500;

function settleVoices(next: VoiceList): void {
  if (voiceList === next) return;
  voiceList = next;
  for (const fn of Array.from(listWatchers)) fn();
}

function watchVoices(speech: SpeechSynthesis): void {
  if (speech.getVoices().length) settleVoices("some");
  if (watched === speech) return;
  watched = speech;
  if (!speech.getVoices().length) voiceList = "unknown";
  speech.addEventListener?.("voiceschanged", () => {
    if (watched === speech && speech.getVoices().length) settleVoices("some");
  });
  setTimeout(() => {
    if (watched === speech && voiceList === "unknown") settleVoices(speech.getVoices().length ? "some" : "none");
  }, VOICES_WAIT_MS);
}

export function onDeviceVoiceChange(fn: () => void): () => void {
  listWatchers.add(fn);
  const speech = synth();
  if (speech) watchVoices(speech);
  return () => {
    listWatchers.delete(fn);
  };
}

/** Electron on Linux lists no voices. */
export function webVoiceAvailable(): boolean {
  const speech = synth();
  if (!speech) return false;
  const platform = window.takoDesktop?.platform;
  if (platform !== undefined && platform !== "darwin" && platform !== "win32") return false;
  watchVoices(speech);
  return voiceList !== "none";
}

// Chrome drops an utterance that is garbage collected mid-speech, and with it its end event
const speaking = new Set<SpeechSynthesisUtterance>();
const pendingWeb = new Set<(result: DeviceSpeakResult) => void>();

export const webSpeaker: DeviceSpeaker = {
  speak(text, { language, rate = 1, onStart } = {}) {
    const speech = synth();
    const value = text.trim();
    if (!speech || !value) return Promise.resolve(value ? "failed" : "done");
    return new Promise((resolve) => {
      const utterance = new window.SpeechSynthesisUtterance(value);
      const voice = bestSystemVoice(speech.getVoices(), language);
      if (voice) utterance.voice = voice;
      if (voice?.lang) utterance.lang = voice.lang;
      else if (language) utterance.lang = language;
      utterance.rate = rate;
      let started = false;
      let guard: ReturnType<typeof setTimeout> | undefined;
      const done = (result: DeviceSpeakResult) => {
        if (!pendingWeb.delete(done)) return;
        clearTimeout(guard);
        utterance.onstart = utterance.onend = utterance.onerror = null;
        speaking.delete(utterance);
        resolve(result);
      };
      const watchdog = (ms: number) => {
        clearTimeout(guard);
        guard = setTimeout(() => done(started ? "done" : "failed"), ms);
      };
      utterance.onstart = () => {
        started = true;
        watchdog(4_000 + (value.length / 12 / Math.max(0.5, rate)) * 1_000);
        onStart?.();
      };
      utterance.onend = () => done("done");
      utterance.onerror = (event) => done(event.error === "canceled" || event.error === "interrupted" ? "stopped" : "failed");
      pendingWeb.add(done);
      speaking.add(utterance);
      watchdog(6_000);
      try {
        // Safari pauses the queue after a tab switch, and a paused queue never starts the next utterance
        if (speech.paused) speech.resume();
        speech.speak(utterance);
      } catch {
        done("failed");
      }
    });
  },
  stop() {
    for (const done of Array.from(pendingWeb)) done("stopped");
    synth()?.cancel();
  },
};

export function deviceSpeaker(): DeviceSpeaker | null {
  const phone = phoneVoice();
  if (phone?.voice) return phone.voice;
  // iOS mutes a web view's speech with the silent switch
  if (phone) return null;
  return webVoiceAvailable() ? webSpeaker : null;
}

export function deviceVoiceAvailable(): boolean {
  return deviceSpeaker() !== null;
}
