import { classifyChallenge, PROBE_EXPRESSION, widgetShown, type PageProbe } from "../browser/cdp/settle.ts";
import type { Surface } from "../../../packages/shared/wire.ts";
import { openBoxLoginPage } from "../box-login-page.ts";

export interface HumanCheckRef { botId: string; threadId: string; messageId: string; site: string; place: Surface }

export const HUMAN_CHECK_PAGE = `JSON.stringify(${PROBE_EXPRESSION})`;

export type HumanCheckPage = PageProbe;

export function humanCheckState(page: HumanCheckPage, frameUrls: readonly string[] = []): "check" | "clear" | "blocked" {
  const challenge = classifyChallenge(page, frameUrls);
  if (challenge?.state === "blocked") return "blocked";
  if (challenge) return "check";
  // an invisible reCAPTCHA sits on many ordinary pages and never asks anyone anything
  return widgetShown([...page.iframes, ...frameUrls]) && !page.answered ? "check" : "clear";
}

export function parseHumanCheckPage(value: unknown): HumanCheckPage | null {
  for (let depth = 0; depth < 2 && typeof value === "string"; depth++) {
    try { value = JSON.parse(value); } catch { return null; }
  }
  const page = value as Partial<HumanCheckPage> | null;
  if (!page || typeof page !== "object" || typeof page.title !== "string" || !Array.isArray(page.iframes) || !Array.isArray(page.scripts) || !Array.isArray(page.selectors)) return null;
  return { title: page.title, text: String(page.text ?? ""), textLength: Number(page.textLength) || 0, nodes: Number(page.nodes) || 0, controls: Number(page.controls) || 0,
    busy: page.busy === true, scripts: page.scripts.map(String), iframes: page.iframes.map(String), selectors: page.selectors.map(String), answered: page.answered === true,
    status: Number(page.status) || 0 };
}

export const CHECK_POLL_MS = 2_500;
export const CHECK_WATCH_MS = 20 * 60_000;
/** Two clear reads in a row, so the gap while the site swaps documents is not taken for the end of the check. */
const CLEAR_READS = 2;

export interface HumanCheckWatchDeps {
  read(ref: HumanCheckRef): Promise<HumanCheckPage | null>;
  waits(ref: HumanCheckRef): boolean;
  cleared(ref: HumanCheckRef): void;
  pollMs?: number;
  limitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

export function createHumanCheckWatch(deps: HumanCheckWatchDeps) {
  const pollMs = deps.pollMs ?? CHECK_POLL_MS;
  const limitMs = deps.limitMs ?? CHECK_WATCH_MS;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.()));
  const watching = new Set<string>();

  async function run(ref: HumanCheckRef): Promise<void> {
    const until = now() + limitMs;
    let clearReads = 0;
    while (now() < until) {
      await sleep(pollMs);
      if (!deps.waits(ref)) return;
      const page = await deps.read(ref).catch(() => null);
      if (!page) { clearReads = 0; continue; }
      clearReads = humanCheckState(page) === "clear" ? clearReads + 1 : 0;
      if (clearReads >= CLEAR_READS) {
        if (deps.waits(ref)) deps.cleared(ref);
        return;
      }
    }
  }

  function watch(ref: HumanCheckRef): Promise<void> {
    if (watching.has(ref.messageId)) return Promise.resolve();
    watching.add(ref.messageId);
    return run(ref)
      .catch((error: unknown) => deps.log?.(`human check on ${ref.site}: watching the page stopped (${error instanceof Error ? error.message : String(error)})`))
      .finally(() => watching.delete(ref.messageId));
  }

  return { watch, watching: (messageId: string) => watching.has(messageId) };
}

/** A reload as a person presses it, answered before the page goes so the eval is not cut off. */
export const RELOAD_PAGE = `(() => { setTimeout(() => location.reload(), 0); return "reloading"; })()`;

export async function readHumanCheckPage(ref: HumanCheckRef, deps: {
  browserEval(ref: HumanCheckRef, expression: string): Promise<unknown>;
  boxChrome(botId: string): Promise<string | false | null>;
  open?: typeof openBoxLoginPage;
}): Promise<HumanCheckPage | null> {
  return parseHumanCheckPage(await evalAtCheck(ref, HUMAN_CHECK_PAGE, deps));
}

export async function reloadHumanCheckPage(ref: HumanCheckRef, deps: Parameters<typeof readHumanCheckPage>[1]): Promise<boolean> {
  return (await evalAtCheck(ref, RELOAD_PAGE, deps).catch(() => null)) !== null;
}

async function evalAtCheck(ref: HumanCheckRef, expression: string, deps: Parameters<typeof readHumanCheckPage>[1]): Promise<unknown> {
  if (ref.place === "browser") return deps.browserEval(ref, expression);
  if (ref.place !== "cloud") return null;
  const url = await deps.boxChrome(ref.botId);
  if (!url) return null;
  const page = await (deps.open ?? openBoxLoginPage)(url);
  if ("refusal" in page) return null;
  try { return (await page.input.engine(["eval", expression]))?.result ?? null; }
  finally { page.close(); }
}
