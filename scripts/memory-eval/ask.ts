import { setTimeout as sleep } from "node:timers/promises";
import type { Gateway } from "./sandbox.ts";

export interface Spent { calls: number; tokens: number }
export interface Ask {
  system?: string;
  prompt: string;
  attempts: number;
  waitStepMs: number;
  timeoutMs: number;
  temperature?: number;
  spent?: Spent;
}
export const PATIENT = { attempts: 8, waitStepMs: 10_000 };
type Completion = { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };

class Refused extends Error {}

async function complete(gateway: Gateway, { system, prompt, temperature, timeoutMs, spent }: Ask): Promise<string> {
  if (spent) spent.calls += 1;
  const res = await fetch(`${gateway.url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${gateway.key}` },
    body: JSON.stringify({ model: gateway.model, temperature, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.text();
  if (!res.ok) {
    const passing = res.status >= 500 || res.status === 408 || res.status === 429;
    throw new (passing ? Error : Refused)(`${res.status} ${body.slice(0, 200)}`);
  }
  const { choices, usage } = JSON.parse(body) as Completion;
  if (spent) spent.tokens += (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0);
  return choices?.[0]?.message?.content?.trim() ?? "";
}

export async function askUntil<T>(gateway: Gateway, ask: Ask, read: (text: string) => T): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= ask.attempts; attempt++) {
    try {
      return read(await complete(gateway, ask));
    } catch (error) {
      last = error;
      if (error instanceof Refused) break;
      if (attempt < ask.attempts) await sleep(ask.waitStepMs * attempt);
    }
  }
  const { message, cause } = last as Error;
  throw new Error(`the gateway gave no usable answer: ${message}${cause instanceof Error ? ` (${cause.message})` : ""}`);
}

export const askJson = <T = any>(gateway: Gateway, ask: Ask, read: (json: any) => T = (json) => json): Promise<T> => askUntil(gateway, ask, (text) => {
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) throw new Error(`no JSON in ${JSON.stringify(text.slice(0, 200))}`);
  return read(JSON.parse(json));
});
