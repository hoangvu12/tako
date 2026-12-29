import { constants, setPriority } from "node:os";
import { DEFAULT_VOICE, isBuiltInVoice, LocalVoiceEngine } from "./engine.ts";
import { ModelStore } from "./models.ts";
import { Peel } from "./peel.ts";
import type { VoiceRequest } from "./voice-process.ts";

if (process.env.TAKO_VOICE_GIVES_WAY) setPriority(constants.priority.PRIORITY_BELOW_NORMAL);

const models = new ModelStore(), engine = new LocalVoiceEngine(models), peel = process.env.TAKO_VOICE_HEARS_WITH === "peel" ? new Peel(models) : null;

function run(request: VoiceRequest): Promise<unknown> {
  switch (request.op) {
    case "warm": return engine.warm(request.halves);
    case "speak": return engine.speak(request.text, isBuiltInVoice(request.voice) ? request.voice : DEFAULT_VOICE, request.speed);
    case "transcribe": return peel ? peel.transcribe(request.samples, request.words) : engine.transcribe(request.samples);
  }
}

process.on("message", (request: VoiceRequest & { id: number }) => {
  run(request).then(
    (value) => process.send?.({ id: request.id, ok: true, value }),
    (error: unknown) => process.send?.({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
});
process.on("disconnect", () => process.exit(0));
