import { clip } from "../host/text-clip.ts";
import { sanitizeUrl } from "../browser-tool-shape.ts";
import { PAGE_AFTER, PAGE_BEFORE, type NewControl, type PageAfter, type PageBefore, type PageChanges, type PendingRequest, type WatchAsk } from "./page-watch.ts";

export const STEP_ANSWER_MS = 1_200;
export const STEP_LOADING_MS = 5_000;
const LOADING_LOOK_MS = 1_000, UNFINISHED_ANSWER_MS = 2_500;

export const NOT_KNOWN = "so it is not known whether it worked. Look at the page before doing it again.";
export const NOTHING_ELSE = "Nothing else on the page changed.";
export const SAME_PAGE_AGAIN = "It shows the same text.";
export const LAST_STEP_DID_NOTHING = "The step before this one did nothing: the page was still the same when this one ran.";
export const NEW_CONTROLS = "New to act on, with refs that work now beside the earlier ones:";

const WAITED_FOR: ReadonlySet<string> = new Set(["agent_browser_click", "agent_browser_press", "agent_browser_hover"]);

export interface StepOutcome { after: PageAfter | null; isLoading: boolean; waitedMs: number }

export interface StepPage {
  after(waitMs: number, pending?: PendingRequest[]): Promise<PageAfter | null>;
  pending(): Promise<PendingRequest[]>;
  stopped(): boolean;
  remainingMs(): number;
}

export async function answerOfStep(tool: string, page: StepPage): Promise<StepOutcome> {
  if (!WAITED_FOR.has(tool)) return { after: await page.after(0), isLoading: false, waitedMs: 0 };
  const started = Date.now();
  const left = (limitMs: number) => Math.min(started + limitMs - Date.now(), page.remainingMs());
  let after = await page.after(Math.max(0, left(STEP_ANSWER_MS)));
  while (!after?.answered && !page.stopped()) {
    const pending = await page.pending();
    if (!pending.length && (after || left(STEP_ANSWER_MS) <= 0)) break;
    const limitMs = pending.length && pending.every(({ isAnswered }) => isAnswered) ? UNFINISHED_ANSWER_MS : STEP_LOADING_MS;
    if (left(limitMs) <= 0) return { after, isLoading: true, waitedMs: limitMs };
    if (!after) await new Promise((resolve) => setTimeout(resolve, 50));
    const next = await page.after(Math.max(0, Math.min(LOADING_LOOK_MS, left(limitMs))), pending);
    after = next ?? after;
    if (next && !next.loads) break;
  }
  return { after, isLoading: false, waitedMs: STEP_ANSWER_MS };
}

export interface LiveStep extends Pick<StepPage, "stopped" | "remainingMs"> {
  actedAt: number;
  ask(ask: WatchAsk): Promise<unknown>;
  requests(): Promise<{ data?: Record<string, unknown> | null } | null>;
}

export const pageBeforeStep = (answer: unknown): PageBefore | null => PAGE_BEFORE.safeParse(answer).data ?? null;

export const seeStep = (tool: string, step: LiveStep): Promise<StepOutcome> =>
  answerOfStep(tool, {
    after: async (waitMs, pending) => PAGE_AFTER.safeParse(await step.ask({ do: "after", waitMs, ...(pending ? { pending } : {}) })).data ?? null,
    pending: async () => openRequests((await step.requests())?.data?.requests, step.actedAt),
    stopped: step.stopped,
    remainingMs: step.remainingMs,
  });

export async function tellStep(tool: string, before: PageBefore, step: LiveStep & { snapshot(): Promise<string> }): Promise<string> {
  const outcome = await seeStep(tool, step);
  return stepAnswer(tool, before, outcome, newControls(outcome).length ? await step.snapshot() : "");
}

export const openRequests = (requests: unknown, since: number): PendingRequest[] =>
  (Array.isArray(requests) ? requests as Array<{ url?: unknown; status?: unknown; error?: unknown; resourceType?: unknown; timestamp?: unknown }> : [])
    .flatMap(({ url, status, error, resourceType, timestamp }) => typeof url === "string" && error === undefined && !(resourceType === "Document" && status !== undefined) && typeof timestamp === "number" && timestamp >= since ? [{ url, at: timestamp, isAnswered: status !== undefined }] : []);

const LINES = 20, LINE_CHARS = 500, CHARS = 1_500, CONTROLS = 15;
const quote = (text: string) => JSON.stringify(clip(text, LINE_CHARS));

function listed(items: readonly string[], what: string): string {
  const shown: string[] = [];
  let chars = 0;
  for (const item of items) {
    if (shown.length === LINES || chars + item.length > CHARS) break;
    shown.push(item);
    chars += item.length;
  }
  return shown.join(", ") + (shown.length < items.length ? ` and ${items.length - shown.length} more ${what}` : "");
}

function linesOnlyIn(next: string[], previous: string[]): string[] {
  const left = new Map<string, number>();
  for (const line of previous) left.set(line, (left.get(line) ?? 0) + 1);
  return next.filter((line) => {
    const count = left.get(line) ?? 0;
    if (count) left.set(line, count - 1);
    return !count;
  });
}

function changesText({ appeared, gone, changed, states }: PageChanges): string {
  return [
    appeared.length ? `Text that appeared on the page: ${listed(appeared.map(quote), "lines")}.` : "",
    gone.length ? `Text that disappeared: ${listed(gone.map(quote), "lines")}.` : "",
    changed.length ? `Text that changed: ${listed(changed.map(([from, to]) => `${quote(from)} is now ${quote(to)}`), "lines")}.` : "",
    states.length ? `Now ${listed(states.map((state) => clip(state.replace(/\s+/gu, " "), LINE_CHARS)), "changes")}.` : "",
  ].filter(Boolean).join(" ");
}

const SNAPSHOT_LINE = /^\s*- ([^\s"[\]]+)(?: "((?:[^"\\]|\\.)*)")?.*\[ref=(e\d+)\]/u;

function refsIn(snapshot: string): Array<{ role: string; name: string; ref: string }> {
  return snapshot.split("\n").flatMap((line) => {
    const [, role, name = "", ref] = SNAPSHOT_LINE.exec(line) ?? [];
    if (!role || !ref) return [];
    try { return [{ role, name: String(JSON.parse(`"${name}"`)), ref }]; } catch { return [{ role, name, ref }]; }
  });
}

export function controlLines(controls: readonly NewControl[], snapshot: string): string[] {
  const refs = refsIn(snapshot);
  const lines = controls.slice(0, CONTROLS).map(({ role, name, place, sameName }) => {
    const same = refs.filter((one) => one.role === role && one.name.replace(/\s+/gu, " ").trim() === name);
    return `- ${role} ${JSON.stringify(name)}${same.length === sameName ? ` [ref=${same[place]!.ref}]` : ""}`;
  });
  return controls.length > CONTROLS ? [...lines, `and ${controls.length - CONTROLS} more; take a snapshot to see them.`] : lines;
}

const isEmpty = (changes: PageChanges) => Object.values(changes).every((list) => !list.length);

export const newControls = ({ after }: StepOutcome): NewControl[] =>
  after ? [...after.byStep.controls, ...after.maybe.controls] : [];

export function stepAnswer(tool: string, before: PageBefore, { after, isLoading, waitedMs }: StepOutcome, snapshot: string): string {
  const notKnown = (why: string) => `${why} within ${waitedMs / 1_000} s, ${NOT_KNOWN}`;
  const about = before.isAsBeforeLastStep ? ` ${LAST_STEP_DID_NOTHING}` : "";
  if (!after) return notKnown("The page could not be read after this step") + about;
  const title = after.title ? ` (${JSON.stringify(after.title)})` : "";
  const address = sanitizeUrl(after.url) || "a new address";
  if (after.page !== before.page) {
    if (after.url !== before.url) return `The page is now ${address}${title}. Refs from earlier snapshots do not apply to it; take a snapshot before acting on refs.`;
    const lines = (text = "") => text.split("\n").filter(Boolean);
    const news = changesText({ appeared: linesOnlyIn(lines(after.text), lines(before.text)), gone: linesOnlyIn(lines(before.text), lines(after.text)), changed: [], controls: [], states: [] });
    return `The page loaded again. Refs from earlier snapshots do not apply to it; take a snapshot before acting on refs. ${news || SAME_PAGE_AGAIN}`;
  }
  const controls = (changes: PageChanges) => changes.controls.length ? `\n${NEW_CONTROLS}\n${controlLines(changes.controls, snapshot).join("\n")}` : "";
  const moved = after.url !== before.url ? `The page is now ${address}${title}.` : "";
  if ((moved && (after.answered || after.isWaiting)) || !isEmpty(after.byStep)) {
    const still = after.isWaiting ? ` It was still loading after ${waitedMs / 1_000} s: look again before you go on.` : "";
    return [moved, changesText(after.byStep)].filter(Boolean).join(" ") + still + controls(after.byStep);
  }
  const maybeText = changesText(after.maybe);
  const maybe = maybeText ? ` This changed meanwhile, maybe by itself: ${maybeText}` : after.maybe.controls.length ? " This came meanwhile, maybe by itself." : "";
  const byItself = after.byItself.length ? ` Only what keeps changing by itself moved: ${listed(after.byItself.map(quote), "lines")}.` : "";
  const nothing = !WAITED_FOR.has(tool) ? NOTHING_ELSE
    : notKnown(isLoading ? "The page is still loading what this step asked for and has shown nothing" : "Nothing on the page answered this step");
  return (moved && `${moved} `) + nothing + about + maybe + byItself + controls(after.maybe);
}
