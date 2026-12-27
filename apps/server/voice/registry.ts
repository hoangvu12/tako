import { appendFileSync } from "node:fs";

import type { CallService } from "./contract.ts";
import { createDeepgram } from "./deepgram.ts";
import type { AgentInUse } from "./elevenlabs-agents.ts";
import { createElevenLabs } from "./elevenlabs.ts";
import { createGemini } from "./gemini.ts";
import { createOpenAi } from "./openai.ts";
import { createXai } from "./xai.ts";

/** Security: these addresses are for stand-ins and only ever on this computer, since a key is sent there. */
export const onThisComputer = (url: string | undefined, scheme: "ws" | "http"): string | undefined =>
  url && new RegExp(`^${scheme}://127\\.0\\.0\\.1:\\d{1,5}(/|$)`).test(url) ? url : undefined;

export const elevenLabsApi = (env: NodeJS.ProcessEnv): string => onThisComputer(env.TAKO_ELEVENLABS_CALLS_API, "http") ?? "https://api.elevenlabs.io/v1";

export function createCallServices({ elevenLabsAgent, elevenLabsToolsMade, env = process.env }: { elevenLabsAgent(): AgentInUse | null; elevenLabsToolsMade(agentId: string, toolIds: readonly string[]): Promise<unknown>; env?: NodeJS.ProcessEnv }): readonly CallService[] {
  const traceFile = env.TAKO_VOICE_TRACE;
  const trace = traceFile ? { trace: (line: string) => appendFileSync(traceFile, `${line}\n`) } : {};
  return [
    createDeepgram({ agentUrl: onThisComputer(env.TAKO_DEEPGRAM_AGENT_URL, "ws"), apiUrl: onThisComputer(env.TAKO_DEEPGRAM_API, "http"), ...trace }),
    createGemini({ liveUrl: onThisComputer(env.TAKO_GEMINI_LIVE_URL, "ws"), apiUrl: onThisComputer(env.TAKO_GEMINI_API, "http"), ...trace }),
    createElevenLabs({ apiUrl: elevenLabsApi(env), agent: elevenLabsAgent, toolsMade: elevenLabsToolsMade, ...trace }),
    createOpenAi({ apiUrl: onThisComputer(env.TAKO_OPENAI_LIVE_URL, "http"), ...trace }),
    createXai({ realtimeUrl: onThisComputer(env.TAKO_XAI_REALTIME_URL, "ws"), apiUrl: onThisComputer(env.TAKO_XAI_VOICE_API, "http"), ...trace }),
  ];
}
