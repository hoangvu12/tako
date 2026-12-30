import { firstText } from "../browser-runtime-results.ts";
import type { RelayedToolSpec } from "../browser-relayed-tools.ts";
import { openStillShowing } from "./agent-browser-args.ts";
import { controlResult, NO_PAGE, runControlStep } from "./control-step.ts";
import { pageAsker } from "./page-things.ts";
import { wasTakenBack } from "./taken-tab.ts";
import { watchScript, type WatchAsk } from "./page-watch.ts";
import { openRequests, pageBeforeStep, seeStep, type LiveStep, type StepOutcome } from "./step-answer.ts";

type Args = Record<string, unknown>;

export interface RelayedBrowser {
  relay(command: Args, timeoutMs: number): Promise<{ success: boolean; data: Args | null; error?: string }>;
  engine(name: string, args: Args, timeoutMs: number): Promise<unknown>;
  isRunning: boolean;
  isStopped(): boolean;
  whyStopped(): Error;
  isLost(error: unknown): boolean;
  remainingMs(): number;
}

const COMMAND_MS = Number(process.env.TAKO_BROWSER_SILENCE_MS) || 15_000;
const PAGE_READ_MS = 5_000, LOADING_PAGE_MS = 3_000, LATE_REQUEST_MS = 1_500, RECENT_REQUEST_MS = 10_000, POLL_MS = 25;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = (text: string) => ({ isError: true, content: [{ type: "text", text }] });

export async function controlByRelay(args: Args, browser: RelayedBrowser): Promise<unknown> {
  const { relay, engine, isStopped, remainingMs } = browser;
  if (!browser.isRunning && args.do === "scene") return controlResult({ scene: NO_PAGE });
  const command = async (asked: Args) => {
    if (isStopped()) throw browser.whyStopped();
    const answer = await relay(asked, Math.max(1, Math.min(COMMAND_MS, remainingMs())));
    if (!answer.success) throw new Error(answer.error ?? "The browser refused that step.");
    return answer.data;
  };
  const evaluate = async (script: string): Promise<unknown> => {
    for (const until = Date.now() + LOADING_PAGE_MS;;) {
      try { return (await command({ action: "evaluate", script }))?.result; }
      catch (error) {
        if (browser.isLost(error) || wasTakenBack(String(error)) || isStopped() || Date.now() >= until) throw error;
        await pause(2 * POLL_MS);
      }
    }
  };
  const watch = async (ask: WatchAsk) => { const said = await evaluate(watchScript(ask)); return typeof said === "string" ? JSON.parse(said) as unknown : said; };
  const requests = () => relay({ action: "requests", type: "document,fetch,xhr" }, 1_000).catch(() => null);
  const isUnanswered = async (since: number) => openRequests((await requests())?.data?.requests, since).some((one) => !one.isAnswered);
  let actedAt = Date.now();
  const live = (): LiveStep => ({ actedAt, ask: watch, requests, stopped: isStopped, remainingMs: () => remainingMs() - PAGE_READ_MS });
  return runControlStep(args, {
    page: pageAsker(evaluate),
    evaluate,
    command: async (asked) => { await command(asked); },
    wordsOf: async (selector) => String((await command({ action: "gettext", selector }))?.text ?? ""),
    tool: async (name, given) => {
      const answer = await engine(name, given, Math.max(1, remainingMs())) as { isError?: boolean };
      return { isError: answer.isError === true && !(name === "agent_browser_open" && openStillShowing(answer)), text: firstText(answer) };
    },
    before: async () => { const before = pageBeforeStep(await watch({ do: "before" })); actedAt = Date.now(); return before; },
    after: async (tool): Promise<StepOutcome> => {
      const outcome = await seeStep(tool, live());
      if (!await isUnanswered(actedAt)) return outcome;
      for (const until = Date.now() + LATE_REQUEST_MS; Date.now() < until && !isStopped() && await isUnanswered(actedAt);) await pause(POLL_MS);
      await pause(POLL_MS);
      return seeStep("", live());
    },
    isBusy: () => isUnanswered(Date.now() - RECENT_REQUEST_MS),
    stopped: isStopped,
  });
}

export async function toolByRelay({ name, inputSchema }: RelayedToolSpec, given: Args, { relay, isLost }: Pick<RelayedBrowser, "relay" | "isLost">, timeoutMs: number): Promise<unknown> {
  const action = name.replace("agent_browser_", "");
  const fields = Object.keys(inputSchema.properties).filter((field) => field in given);
  try {
    const answer = await relay({ action, ...Object.fromEntries(fields.map((field) => [field, given[field]])) }, timeoutMs);
    if (!answer.success) return failed(answer.error ?? `The browser could not ${action} that element.`);
    return { content: [{ type: "text", text: JSON.stringify({ success: true, data: answer.data }) }] };
  } catch (error) {
    if (isLost(error)) throw error;
    return failed(error instanceof Error ? error.message : String(error));
  }
}
