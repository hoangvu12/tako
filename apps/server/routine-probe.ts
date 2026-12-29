import { CONTROL_TOOL } from "./control/control-tool.ts";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { PermissionRules } from "../../packages/shared/permission-rules.ts";
import type { RoutineProbe } from "../../packages/shared/routines.ts";
import { writeFileAtomic } from "./atomic.ts";
import { clean, recordsBlock, recordsText } from "./records-block.ts";
import type { Routine, RoutineCheckResult, RoutineChecks, RoutineRun } from "./routines.ts";
import { dealtWith } from "./routine-outcomes.ts";
import type { ScriptOutcome } from "./routine-script.ts";
import { fetchPublicPage, pageText, type PublicPage } from "./wait-probes.ts";

export const PROBES_FILE = "routine-probes.json";
const KEY_PREFIX = "prb-";
const EXCERPT = 6_000;
const FEED_ITEMS = 30;
const STEPS_KEPT = 20;
export const PENDING_MS = 3 * 60 * 60_000;
export const STUCK_AFTER = 3;
const RETRY_FIRST_MS = 15 * 60_000;
export const RETRY_MAX_MS = 4 * 60 * 60_000;

export interface ProbeReading {
  value: string;
  items?: Array<{ id: string; title: string; link?: string }>;
  text?: string;
  price?: string;
}

interface Kept {
  url: string;
  kind: RoutineProbe["kind"];
  value: string;
  seen?: string[];
  price?: string;
  fails?: number;
  retryAt?: number;
  trouble?: string;
  last?: string;
  wokeForSteps?: string[];
  pending?: Record<string, { at: number; value: string; step?: string; seen?: string[]; price?: string; last?: string }>;
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);
const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", "#39": "'" };
const unescape = (text: string) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ENTITY[name]!).trim();
const tag = (block: string, name: string): string | undefined => {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return match ? unescape(match[1]!) : undefined;
};

export function feedItems(xml: string): NonNullable<ProbeReading["items"]> {
  const items: NonNullable<ProbeReading["items"]> = [];
  for (const match of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const block = match[2]!;
    const href = /<link[^>]*\bhref=["']([^"']+)["']/i.exec(block)?.[1];
    const link = tag(block, "link") || href;
    const id = tag(block, "guid") || tag(block, "id") || link || tag(block, "title");
    if (id) items.push({ id: id.slice(0, 500), title: (tag(block, "title") ?? "").slice(0, 300), ...(link ? { link: link.slice(0, 1_000) } : {}) });
    if (items.length >= FEED_ITEMS) break;
  }
  return items;
}

export function pagePrice(html: string, text: string): string | null {
  const structured = /"price"\s*:\s*"?(\d[\d,]*(?:\.\d+)?)"?/.exec(html)?.[1] ??
    /itemprop=["']price["'][^>]*content=["']([\d.,]+)["']/i.exec(html)?.[1] ??
    /property=["'](?:product|og):price:amount["'][^>]*content=["']([\d.,]+)["']/i.exec(html)?.[1];
  const currency = /"priceCurrency"\s*:\s*"([A-Z]{3})"/.exec(html)?.[1];
  if (structured) return currency ? `${structured} ${currency}` : structured;
  const shown = /([$€£₹¥])\s?(\d[\d,]*(?:\.\d{1,2})?)/.exec(text);
  return shown ? `${shown[1]}${shown[2]}` : null;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function sectionOf(html: string, selector: string): string | null {
  const parts = /^([a-z][a-z0-9-]*)?(?:([#.])([\w-]+))?$/i.exec(selector);
  if (!parts || (!parts[1] && !parts[3])) return null;
  const [, tag, sign, name] = parts;
  const id = new RegExp(`\\bid\\s*=\\s*(["']?)${escapeRe(name ?? "")}\\1(?=[\\s/>]|$)`, "i");
  const classes = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
  for (const open of html.matchAll(new RegExp(`<(${tag ? escapeRe(tag) : "[a-z][a-z0-9-]*"})\\b([^>]*)>`, "gi"))) {
    const attrs = open[2] ?? "";
    if (sign === "#" && !id.test(attrs)) continue;
    if (sign === ".") {
      const list = classes.exec(attrs);
      if (!list || !(list[1] ?? list[2] ?? list[3] ?? "").split(/\s+/).includes(name!)) continue;
    }
    const element = open[1]!.toLowerCase();
    const start = open.index! + open[0].length;
    if (VOID.has(element) || open[0].endsWith("/>")) return "";
    const walker = new RegExp(`<(/?)${escapeRe(element)}\\b[^>]*>`, "gi");
    walker.lastIndex = start;
    let depth = 1;
    for (let step = walker.exec(html); step; step = walker.exec(html)) {
      if (step[0].endsWith("/>")) continue;
      depth += step[1] ? -1 : 1;
      if (depth === 0) return html.slice(start, step.index);
    }
    return html.slice(start);
  }
  return null;
}

export const probeSource = (probe: RoutineProbe) =>
  probe.kind === "script" ? `code:${sha(probe.code ?? "")}` : probe.selector ? `${probe.url} ${probe.selector}` : probe.url;

export function readingOf(probe: RoutineProbe, page: Extract<PublicPage, { ok: true }>): ProbeReading | { error: string } {
  const whole = page.body.toString("utf8");
  const body = probe.selector ? sectionOf(whole, probe.selector) : whole;
  if (body === null) return { error: `Nothing on the page matches ${probe.selector}.` };
  if (probe.kind === "feed") {
    const items = feedItems(body);
    return items.length ? { value: sha(items.map((item) => item.id).join("\n")), items } : { error: "It has no feed items to read." };
  }
  const text = pageText(body);
  if (probe.kind === "price") {
    const price = pagePrice(body, text);
    return price ? { value: price, price } : { error: "No price could be found on it." };
  }
  return text ? { value: sha(text), text } : { error: "The page has no words to compare." };
}

type StoppedScript = Exclude<ScriptOutcome, { outcome: "returned" | "computer-off" }>;

export interface RoutineProbesDeps {
  dataDir: string;
  now?: () => number;
  fetch?: (url: string) => Promise<PublicPage>;
  script: (routine: Routine, code: string, dryRun: boolean) => Promise<ScriptOutcome>;
  rules(): PermissionRules;
  failed?(routine: Routine, sentence: string, count: number): void;
}

export function createRoutineProbes(deps: RoutineProbesDeps) {
  const file = join(deps.dataDir, PROBES_FILE);
  const now = deps.now ?? Date.now;
  const fetchPage = deps.fetch ?? fetchPublicPage;
  let state: Record<string, Kept> = {};
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) state = value as Record<string, Kept>;
  } catch { /* none yet */ }

  const save = () => {
    try { writeFileAtomic(file, `${JSON.stringify(state)}\n`, { mode: 0o600 }); }
    catch (error) { console.warn(`probes: could not save ${file}: ${error instanceof Error ? error.message : String(error)}`); }
  };
  const ownerOf = (key: string): Kept | undefined => Object.values(state).find((kept) => kept.pending?.[key]);
  const host = (url: string) => { try { return new URL(url).hostname; } catch { return url; } };

  async function read(probe: RoutineProbe): Promise<ProbeReading | { error: string }> {
    const page = await fetchPage(probe.url);
    return page.ok ? readingOf(probe, page) : { error: page.error };
  }

  function prompt(routine: Routine, probe: RoutineProbe, kept: Kept, reading: ProbeReading, newItems: NonNullable<ProbeReading["items"]>): string {
    const source = probe.kind === "script" ? "the routine's own script" : `${host(probe.url)}, a public web page`;
    const lines = [routine.prompt.trim(), ""];
    if (probe.kind === "script") {
      lines.push("The routine's script ran without you and returned something new. What it returned now:", recordsText(source, reading.text!));
      if (kept.last) lines.push("What it returned last time, already dealt with:", recordsText(source, kept.last));
    } else if (probe.kind === "price") {
      lines.push(`The routine's price check found that the price at ${probe.url} changed from ${clean(kept.price ?? kept.value, 60)} to ${clean(reading.price!, 60)}.`);
    } else if (probe.kind === "feed") {
      lines.push(`The routine's feed check found ${newItems.length} new item${newItems.length === 1 ? "" : "s"} in ${probe.url}:`,
        recordsBlock(source, newItems.map((item) => `${item.title || "(untitled)"}${item.link ? ` · ${item.link}` : ""}`)));
    } else {
      const part = probe.selector ? ` (the part ${probe.selector})` : "";
      lines.push(`The routine's page check found that ${probe.url}${part} changed since the last check. What it says now:`, recordsText(source, reading.text!.slice(0, EXCERPT)));
    }
    lines.push("If the change does not matter for these instructions, answer with one short line saying so.");
    return lines.join("\n");
  }

  function whyItStopped({ id, probe }: Routine, stopped: StoppedScript): string[] {
    const { post, saveTo, saveMode } = probe!;
    const save = `trigger action=update, trigger_id "${id}", check ${JSON.stringify({ kind: "script", post, save_to: saveTo, save_mode: saveMode, code: "..." })}`;
    if (stopped.outcome === "would-change") return ["This is a test run, so the routine's script was only tried out. It worked up to its first step that changes or sends something, and stopped there:", stopped.step];
    if (stopped.outcome === "failed") return [
      `The routine's script runs without you and ${post ? "posts what it returns in the chat itself" : "wakes you only for something new"}. This time it failed, so its work isn't done; steps listed as done are done. What went wrong:`, stopped.said,
      `If the script is at fault, save a mended one: ${save}.`,
    ];
    const doIt = stopped.step.startsWith(`${CONTROL_TOOL} `) ? "do what is left of the job yourself, with steps, never the whole job again" : "make that call yourself";
    const forLaterRuns = `A command the script runs every time is allowed for later runs too when you save the script again as it is: ${save}.`;
    if (stopped.outcome === "blocked") return [
      "The routine's script runs without you. This time it stopped at a step that was blocked; steps listed as done are done. The step:", stopped.step, stopped.said,
      `If you ask, ${doIt}. ${forLaterRuns}`,
    ];
    if (stopped.outcome === "refused-before") return [
      `The routine's script runs without you. This time it stopped at a step ${stopped.earlierAnswer === "said-no" ? "the person already said no to" : "the person was asked about and has not answered"}; steps listed as done are done. The step:`, stopped.step, ...(stopped.said ? ["How the script ended after it:", stopped.said] : []),
      `Tell them what the routine leaves out because of it, or save a script without that step: ${save}. Later runs stop there without waking you, until the script or a rule changes or the person writes in this chat.`,
    ];
    return [
      "The routine's script runs without you. This time it stopped before a step that needs the person's yes; steps listed as done are done. The step:", stopped.step, stopped.said,
      `Now ${doIt}, and the person gets the card for it. ${forLaterRuns}`,
    ];
  }

  const stoppedPrompt = (routine: Routine, code: string, stopped: StoppedScript) =>
    [routine.prompt.trim(), "", ...whyItStopped(routine, stopped), "The script:", recordsText("the routine's own script", code)].join("\n");

  const checks: RoutineChecks & { keepBaseline(routine: Routine, output: string): void; startOver(routineId: string): void } = {
    startOver(routineId) {
      if (!state[routineId]) return;
      delete state[routineId];
      save();
    },
    keepBaseline(routine, output) {
      const { kind } = routine.probe!, url = probeSource(routine.probe!), before = state[routine.id];
      const reading = { at: now(), value: sha(output), last: output };
      const unanswered = Object.keys(before?.pending ?? {});
      state[routine.id] = !unanswered.length ? { url, kind, ...reading } : {
        ...(before!.url === url && before!.value ? before! : { url, kind, value: sha("") }),
        pending: Object.fromEntries(unanswered.map((key) => [key, reading])),
      };
      save();
    },
    async check(routine, context): Promise<RoutineCheckResult> {
      const probe = routine.probe;
      if (!probe) return {};
      if (context.hold) return { held: true };
      const entries = context.dryRun ? structuredClone(state) : state;
      const keep = context.dryRun ? () => {} : save;
      let kept: Kept | undefined = entries[routine.id];
      const from = probeSource(probe);
      if (kept && probe.kind === "script" && /^(?:apps|script):/.test(kept.url)) Object.assign(kept, { url: from, kind: probe.kind });
      if (kept && (kept.url !== from || kept.kind !== probe.kind)) kept = undefined;
      for (const [key, pending] of Object.entries(kept?.pending ?? {})) if (now() - pending.at > PENDING_MS) delete kept!.pending![key];
      if (!context.dryRun && kept?.pending && Object.keys(kept.pending).length) return { held: true };
      if (!context.manual && kept?.retryAt !== undefined && now() < kept.retryAt) return { held: true, ...(kept.trouble ? { trouble: kept.trouble } : {}) };
      const wake = (value: string, run: Omit<NonNullable<RoutineCheckResult["run"]>, "key">, step?: string): RoutineCheckResult => {
        kept ??= entries[routine.id] = { url: from, kind: probe.kind, value: "" };
        const key = `${KEY_PREFIX}${randomUUID()}`;
        kept.pending = { [key]: { at: now(), value, ...(step ? { step } : {}) } };
        keep();
        return { run: { key, ...run } };
      };
      let reading: ProbeReading | { error: string };
      if (probe.kind === "script") {
        const code = probe.code!, ran = await deps.script(routine, code, context.dryRun === true);
        if (ran.outcome === "computer-off") return { trouble: ran.said };
        if (ran.outcome !== "returned") {
          const step = "step" in ran ? sha(JSON.stringify([ran.step, deps.rules(), ...(ran.outcome === "refused-before" && ran.said ? [ran.said] : [])])) : undefined;
          if (ran.outcome === "refused-before" && step && kept?.wokeForSteps?.includes(step)) return { stopped: ran.earlierAnswer };
          return wake(kept?.value ?? "", { prompt: stoppedPrompt(routine, code, ran) }, step);
        }
        if (probe.post) return ran.output ? wake("", { prompt: routine.prompt, post: ran.output }) : {};
        reading = { value: sha(ran.output), text: ran.output };
      } else reading = await read(probe);
      if ("error" in reading) {
        const sentence = `Couldn't check ${host(probe.url)}: ${reading.error}`;
        kept ??= entries[routine.id] = { url: from, kind: probe.kind, value: "" };
        const fails = (kept.fails ?? 0) + 1;
        Object.assign(kept, { fails, trouble: sentence }, fails >= STUCK_AFTER ? { retryAt: now() + Math.min(RETRY_FIRST_MS * 2 ** (fails - STUCK_AFTER), RETRY_MAX_MS) } : {});
        keep();
        if (fails === STUCK_AFTER && !context.dryRun) deps.failed?.(routine, sentence, fails);
        return { trouble: sentence };
      }
      if (kept) for (const field of ["fails", "retryAt", "trouble"] as const) delete kept[field];
      const last = probe.kind === "script" ? reading.text : undefined;
      const seen = reading.items?.map((item) => item.id);
      if (!kept?.value) {
        entries[routine.id] = { url: from, kind: probe.kind, value: reading.value, ...(seen ? { seen } : {}), ...(reading.price ? { price: reading.price } : {}), ...(last ? { last } : {}) };
        keep();
        return {};
      }
      const { seen: before } = kept, fresh = reading.items?.filter((item) => !before?.includes(item.id)) ?? [];
      const nothing = probe.kind === "script" && reading.text === "";
      const changed = !nothing && (probe.kind === "feed" ? fresh.length > 0 : reading.value !== kept.value);
      if (!changed) {
        if (nothing) Object.assign(kept, { value: reading.value, last: "" });
        if (seen) kept.seen = seen;
        keep();
        return {};
      }
      const key = `${KEY_PREFIX}${randomUUID()}`;
      kept.pending = { [key]: { at: now(), value: reading.value, ...(seen ? { seen } : {}), ...(reading.price ? { price: reading.price } : {}), ...(last === undefined ? {} : { last }) } };
      keep();
      return { run: { key, prompt: prompt(routine, probe, kept, reading, fresh) } };
    },
    release(key) {
      const kept = ownerOf(key);
      if (!kept) return;
      delete kept.pending![key];
      save();
    },
    settled(run: RoutineRun) {
      const key = run.checkKey;
      const kept = key ? ownerOf(key) : undefined;
      if (!key || !kept) return;
      const pending = kept.pending![key]!;
      if (dealtWith(run)) Object.assign(kept, { value: pending.value, at: now() }, pending.seen ? { seen: pending.seen } : {}, pending.price ? { price: pending.price } : {}, pending.last === undefined ? {} : { last: pending.last }, pending.step ? { wokeForSteps: [...(kept.wokeForSteps ?? []).filter((step) => step !== pending.step), pending.step].slice(-STEPS_KEPT) } : {});
      if (run.status === "completed" || run.status === "failed" || run.status === "cancelled" || run.status === "missed") {
        delete kept.pending![key];
        save();
      }
    },
  };
  return checks;
}

export function withProbes(inner: RoutineChecks | undefined, probes: RoutineChecks): RoutineChecks {
  return {
    check: (routine, context) => routine.checks?.includes("probe") ? probes.check(routine, context) : inner?.check(routine, context) ?? Promise.resolve({}),
    release: (key) => (key.startsWith(KEY_PREFIX) ? probes.release(key) : inner?.release(key)),
    settled: (run) => (run.checkKey?.startsWith(KEY_PREFIX) ? probes.settled(run) : inner?.settled(run)),
  };
}
