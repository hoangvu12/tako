import { createRoot } from "react-dom/client";
import { Composer } from "../../apps/web/src/components/Composer";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { DEFAULT_VOICE_PREFS, setVoicePrefs } from "../../apps/web/src/lib/voice-input/prefs";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import { createSpeechTranscript } from "../../apps/desktop/speech-transcript.mjs";
import "../../apps/web/src/styles.css";

setLocale("en");
// the first press would show which recognizer listens (92025211a); this fixture has seen it
setVoicePrefs({ ...DEFAULT_VOICE_PREFS, firstRunSeen: true });

type Line = { text?: string; partial?: boolean; utteranceFinal?: boolean; speechStart?: number };
let normalize = createSpeechTranscript();
const listeners = new Set<(line: Line) => void>();
const oldListeners = new Set<(line: Line) => void>();
const ends = new Set<(info: { code: number }) => void>();
let starts = 0;
let stops = 0;
let capturing = false;
window.takoDesktop = {
  platform: "darwin",
  getCapabilities: async () => initialDesktopCapabilities(),
  speechStart: async () => { starts++; capturing = true; normalize = createSpeechTranscript(); },
  speechStop: async () => { stops++; capturing = false; },
  speechFinish: async () => { stops++; capturing = false; },
  onSpeechLevel: () => () => {},
  onSpeechTranscript: (cb: (line: Line) => void) => {
    listeners.add(cb);
    oldListeners.add(cb);
    return () => listeners.delete(cb);
  },
  onSpeechEnd: (cb: (info: { code: number }) => void) => { ends.add(cb); return () => ends.delete(cb); },
} as unknown as typeof window.takoDesktop;

Object.assign(window, { dictationFixture: {
  stats: () => ({ starts, stops, capturing }),
  hear: (line: Line) => { for (const cb of listeners) cb(normalize(line)); },
  late: (text: string) => { for (const cb of oldListeners) cb({ text, partial: true }); },
} });

function Fixture() {
  const { state } = useStore();
  const bot = state.bots.find(candidate => !candidate.hidden);
  return <main className="mx-auto max-w-xl p-4">
    <h1>Synthetic dictation fixture — no microphone</h1>
    {bot && <Composer bot={bot} />}
  </main>;
}
const root = createRoot(document.getElementById("root")!);
root.render(<StoreProvider><DesktopCapabilitiesProvider><Fixture /></DesktopCapabilitiesProvider></StoreProvider>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
