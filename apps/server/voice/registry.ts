import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import type { KeyedCallService } from "./contract.ts";
import { createDeepgram } from "./deepgram.ts";
import type { AgentInUse } from "./elevenlabs-agents.ts";
import { createElevenLabs } from "./elevenlabs.ts";
import { createGemini } from "./gemini.ts";
import { createOpenAi } from "./openai.ts";
import { createXai } from "./xai.ts";

const VOICES_ANSWER_MS = 3_000;

/** Security: these addresses are for stand-ins and only ever on this computer, since a key is sent there. */
export const onThisComputer = (url: string | undefined, scheme: "ws" | "http"): string | undefined =>
  url && new RegExp(`^${scheme}://127\\.0\\.0\\.1:\\d{1,5}(/|$)`).test(url) ? url : undefined;

export const elevenLabsApi = (env: NodeJS.ProcessEnv): string => onThisComputer(env.TAKO_ELEVENLABS_CALLS_API, "http") ?? "https://api.elevenlabs.io/v1";

export function voiceTrace(env: NodeJS.ProcessEnv = process.env): { trace?(line: string): void } {
  const file = env.TAKO_VOICE_TRACE;
  return file ? { trace: (line) => appendFileSync(file, `${line}\n`) } : {};
}

/** A service of its own ends a call that names a voice the account no longer has. */
const speakingWithAVoiceItHas = (service: KeyedCallService): KeyedCallService => ({
  ...service,
  open: async (input, on, signal) => {
    const voices = input.voice ? await Promise.race([service.voices(input.key, signal).catch(() => null), delay(VOICES_ANSWER_MS, null, { ref: false })]) : null;
    return service.open(voices && !voices.some(({ id }) => id === input.voice) ? { ...input, voice: "" } : input, on, signal);
  },
});

export function createCallServices({ elevenLabsAgent, elevenLabsToolsMade, env = process.env }: { elevenLabsAgent(): AgentInUse | null; elevenLabsToolsMade(agentId: string, toolIds: readonly string[]): Promise<unknown>; env?: NodeJS.ProcessEnv }): readonly KeyedCallService[] {
  const trace = voiceTrace(env);
  const services = [
    createDeepgram({ agentUrl: onThisComputer(env.TAKO_DEEPGRAM_AGENT_URL, "ws"), apiUrl: onThisComputer(env.TAKO_DEEPGRAM_API, "http"), ...trace }),
    createGemini({ liveUrl: onThisComputer(env.TAKO_GEMINI_LIVE_URL, "ws"), apiUrl: onThisComputer(env.TAKO_GEMINI_API, "http"), ...trace }),
    createElevenLabs({ apiUrl: elevenLabsApi(env), agent: elevenLabsAgent, toolsMade: elevenLabsToolsMade, ...trace }),
    createOpenAi({ apiUrl: onThisComputer(env.TAKO_OPENAI_LIVE_URL, "http"), ...trace }),
    createXai({ realtimeUrl: onThisComputer(env.TAKO_XAI_REALTIME_URL, "ws"), apiUrl: onThisComputer(env.TAKO_XAI_VOICE_API, "http"), ...trace }),
  ];
  return services.map(speakingWithAVoiceItHas);
}
