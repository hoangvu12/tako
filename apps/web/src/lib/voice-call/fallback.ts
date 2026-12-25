// What a call uses until the built-in voice's models are on this computer: the computer's own voice and recognizer.
// Neither goes through the page's echo canceller, so while they are in use the call takes turns.
import { bestSystemVoice, deviceSpeaker, deviceVoiceAvailable, speakableChunks } from "../device-voice";
import { speechBridge } from "../speech";

export { bestSystemVoice };

export function systemVoiceAvailable(): boolean {
  return deviceVoiceAvailable();
}

export async function systemSpeak(text: string, { speed, signal, onStart, language }: { speed: number; signal: AbortSignal; onStart?: () => void; language?: string }): Promise<void> {
  const device = deviceSpeaker();
  if (!device || signal.aborted) return;
  const stop = () => device.stop();
  signal.addEventListener("abort", stop, { once: true });
  try {
    let first = true;
    for (const chunk of speakableChunks(text, language)) {
      if (signal.aborted) return;
      const result = await device.speak(chunk, { rate: speed, language, onStart: first ? onStart : undefined });
      first = false;
      if (result !== "done") return;
    }
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export function systemListenerAvailable(): boolean {
  return typeof speechBridge()?.speechStart === "function";
}

export const SYSTEM_ENDPOINT_MS = 800;

export class SystemListener {
  private running = false;
  failed = false;
  private offs: Array<() => void> = [];
  private readonly onSaid: (text: string) => void;
  private readonly language: string | undefined;
  private readonly vocabulary: string[];

  constructor(onSaid: (text: string) => void, language?: string, vocabulary: string[] = []) {
    this.onSaid = onSaid;
    this.language = language;
    this.vocabulary = vocabulary;
  }

  get active(): boolean {
    return this.running;
  }

  start(): void {
    const bridge = speechBridge();
    if (this.running || this.failed || !bridge?.speechStart) return;
    this.running = true;
    this.offs = [
      bridge.onSpeechTranscript((line) => {
        if (!this.running || line.error || typeof line.text !== "string" || line.partial !== false) return;
        const said = line.text.trim();
        if (said) this.onSaid(said);
      }),
      bridge.onSpeechEnd(({ code }) => {
        if (!this.running) return;
        this.running = false;
        this.release();
        if (!code) this.start();
        else this.failed = true;
      }),
    ];
    void bridge.speechStart({ endpointMs: SYSTEM_ENDPOINT_MS, ...(this.language ? { locale: this.language } : {}), ...(this.vocabulary.length ? { vocabulary: this.vocabulary } : {}) }).catch(() => {
      this.running = false;
      this.failed = true;
      this.release();
    });
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.release();
    void speechBridge()?.speechStop();
  }

  private release(): void {
    for (const off of this.offs.splice(0)) off();
  }
}
