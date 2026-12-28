import type { LocalModelState } from "../../../../packages/shared/voice-services.ts";
import type { ModelToPick, VoiceHere } from "../presets/models-here.ts";

export const BYTES_OF = { tinyasr: 32_000_000, moonshine: 67_000_000, phonon: 76_000_000, kokoro: 106_000_000, program: 12_000_000 } as const;
type Model = Exclude<keyof typeof BYTES_OF, "program">;

interface Here {
  states?: Partial<Record<Model, LocalModelState>>;
  hears?: readonly Model[];
  speaks?: readonly Model[];
  programBytesLeft?: number;
}

export function voiceHereStandIn({ states = {}, hears = ["moonshine"], speaks = ["kokoro"], programBytesLeft = BYTES_OF.program }: Here = {}): VoiceHere {
  const modelCalled = (id: Model): ModelToPick => {
    const state = states[id] ?? { phase: "missing" }, bytes = BYTES_OF[id], received = state.phase === "ready" ? bytes : "received" in state ? state.received : 0;
    return { id, name: id, languages: ["en"], line: "englishOnly", bytes, bytesLeft: bytes - received, state, knowsTheLanguage: true, downloadedAs: id === "tinyasr" ? "tinyasr-vi" : id };
  };
  return { hear: hears.map(modelCalled), speak: speaks.map(modelCalled), programBytesLeft: (downloads) => (downloads.length ? programBytesLeft : 0) };
}
