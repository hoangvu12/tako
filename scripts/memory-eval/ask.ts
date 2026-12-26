import { setTimeout as sleep } from "node:timers/promises";
import type { Gateway } from "./sandbox.ts";

export interface Spent { calls: number; tokens: number }
export interface Ask {
  system?: string;
  prompt: string;
  attempts: number;
  waitMs(failedAttempt: number, error: Error): number;
  stopWhenRefused?: boolean;
  timeoutMs?: number;
  temperature?: number;
  spent?: Spent;
  failure?: string;
}
type Completion = { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };

export class NoAnswer extends Error {}
export class Refused extends NoAnswer {}

async function complete(gateway: Gateway, { system, prompt, temperature, timeoutMs, spent }: Ask): Promise<string> {
  if (spent) spent.calls += 1;
  const res = await fetch(`${gateway.url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${gateway.key}` },
    body: JSON.stringify({ model: gateway.model, temperature, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }] }),
    ...(timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(timeoutMs) }),
  });
  const body = await res.text();
  if (!res.ok) {
    const passing = res.status >= 500 || res.status === 408 || res.status === 429;
    throw new (passing ? Error : Refused)(`${res.status} ${body.slice(0, 200)}`);
  }
  let completion: Completion;
  try {
    completion = JSON.parse(body);
  } catch {
    throw new Error(`${res.status} without JSON: ${body.slice(0, 200)}`);
  }
  const { choices, usage } = completion;
  if (spent) spent.tokens += (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0);
  return choices?.[0]?.message?.content?.trim() ?? "";
}

export async function askUntil<T>(gateway: Gateway, ask: Ask, read: (text: string) => T): Promise<T> {
  let last = new Error("not asked");
  for (let attempt = 1; attempt <= ask.attempts; attempt++) {
    try {
      return read(await complete(gateway, ask));
    } catch (error) {
      last = error as Error;
      if (ask.stopWhenRefused && last instanceof Refused) break;
      await sleep(ask.waitMs(attempt, last));
    }
  }
  const reason = `${ask.failure ?? "gateway gave no answer"}: ${last.message}${last.cause instanceof Error ? ` (${last.cause.message})` : ""}`;
  throw last instanceof Refused ? new Refused(reason) : new NoAnswer(reason);
}

export function readJson<T>(text: string, read: (json: any) => T): T {
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) throw new Error(`no JSON in ${JSON.stringify(text.slice(0, 200))}`);
  return read(JSON.parse(json));
}

export const askJson = <T = any>(gateway: Gateway, ask: Ask, read: (json: any) => T = (json) => json): Promise<T> =>
  askUntil(gateway, ask, (text) => readJson(text, read));
