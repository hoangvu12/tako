import type { VoiceProcess } from "../../local-voice/voice-process.ts";
import { onThisComputer } from "../registry.ts";
import type { SpeakingService } from "./contract.ts";
import { createDeepgramSpeaking } from "./deepgram.ts";
import { createElevenLabsSpeaking } from "./elevenlabs.ts";
import { createGeminiSpeaking } from "./gemini.ts";
import { createKokoro } from "./kokoro.ts";
import { createOnComputerSpeaking, type HeldOnComputer, type VoiceOnComputer } from "./on-computer.ts";
import { createOpenAiSpeaking } from "./openai.ts";
import type { Phonon } from "./phonon.ts";
import { createXaiSpeaking } from "./xai.ts";

interface OnComputer extends HeldOnComputer { kokoro: Pick<VoiceProcess, "speak" | "warm">; phonon?: Phonon; others?: readonly VoiceOnComputer[] }

const withPhononFirst = ({ kokoro, phonon, others = [] }: OnComputer): readonly [VoiceOnComputer, ...VoiceOnComputer[]] => phonon ? [phonon, createKokoro(kokoro), ...others] : [createKokoro(kokoro), ...others];

export function createSpeakingServices(env: NodeJS.ProcessEnv = process.env, onComputer?: OnComputer): readonly SpeakingService[] {
  const standIn = onThisComputer(env.TAKO_SPEAKING_API, "http");
  const at = (id: string, address: string) => standIn ? `${standIn}/${id}` : address;
  return [
    createElevenLabsSpeaking(at("elevenlabs", "https://api.elevenlabs.io")),
    createDeepgramSpeaking(at("deepgram", "https://api.deepgram.com")),
    createOpenAiSpeaking(at("openai", "https://api.openai.com")),
    createGeminiSpeaking(at("gemini", "https://generativelanguage.googleapis.com")),
    createXaiSpeaking(at("xai", "https://api.grok.com")),
    ...(onComputer ? [createOnComputerSpeaking(onComputer, ...withPhononFirst(onComputer))] : []),
  ];
}

export const SPEAKING: readonly Pick<SpeakingService, "id" | "models">[] = createSpeakingServices({});
