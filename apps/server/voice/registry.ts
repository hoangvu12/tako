import { appendFileSync } from "node:fs";

import type { CallService } from "./contract.ts";
import { createDeepgram } from "./deepgram.ts";

const onThisComputer = (url: string | undefined, scheme: "ws" | "http"): string | undefined =>
  url && new RegExp(`^${scheme}://127\\.0\\.0\\.1:\\d{1,5}(/|$)`).test(url) ? url : undefined;

/** Every service a call can run through. `TAKO_VOICE_TRACE` names a file for the order and times of a service's messages;
 * the addresses are for stand-ins and only ever on this computer, since a key is sent there. */
export function createCallServices(env: NodeJS.ProcessEnv = process.env): readonly CallService[] {
  const traceFile = env.TAKO_VOICE_TRACE;
  return [
    createDeepgram({
      agentUrl: onThisComputer(env.TAKO_DEEPGRAM_AGENT_URL, "ws"),
      apiUrl: onThisComputer(env.TAKO_DEEPGRAM_API, "http"),
      ...(traceFile ? { trace: (line) => appendFileSync(traceFile, `${line}\n`) } : {}),
    }),
  ];
}
