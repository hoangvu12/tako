// Security invariant: a read-and-draft routine run is unattended and its prompt carries untrusted mail and invite text
// beside the person's private data, so it gets no way to act outside or to persist anything. Everything is allow-only:
// - the engine runs at Ask, and the server answers every request in the run itself: each is refused, never a card;
// - of Tako's own routes it may reach only conversation reads, the paging of its own long results, the engine's
//   hooks, the connected-apps relay and send_message, which posts only into the run's own conversation;
// - through the relay it may only read Gmail and Google Calendar, and write a draft replying in one of the threads its
//   checks handed it, to that thread's sender, once;
// - what those reads return reaches it only as records;
// - no browser, computer, phone or other tools are mounted, and nothing it says is captured into memory.
import type { AppCall } from "../../packages/shared/app-calls.ts";
import type { RuntimeEvent } from "../../packages/shared/runtime-events.ts";
import type { ProviderAdapter } from "./contracts.ts";
import { SEND_MESSAGE_PATH } from "./drivers/agents-send-message-tool.ts";
import type { DecisionRow } from "./decision-log.ts";
import type { RoutineRun } from "./routines.ts";

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
type Adapter = Pick<ProviderAdapter, "respondToRequest" | "interruptTurn">;
type Say = (message: { role: "bot"; kind: "activity"; tool: { name: string; ok: boolean } }) => unknown;
type Bot = { id: string; name: string; modelSelection: { instanceId: string } };

/** The system prompt a read-and-draft run keeps: who the person is, where its files are, its connected apps and what a
 * routine run is. No memory, recent work, team notes, skills or tool guides: less to leak, and a smaller turn. */
export const READ_AND_DRAFT_PARTS: ReadonlySet<string> = new Set(["user-profile", "files", "apps", "routine-execution", "automation-reply", "webhook", "channel"]);
/** The integrations a read-and-draft run keeps: Tako's own tools (fenced by route), the connected apps (fenced
 * by call) and the engine's hooks. */
export const READ_AND_DRAFT_TOOLS: ReadonlySet<string> = new Set(["agents", "apps", "hooks"]);

export const READ_AND_DRAFT_REFUSAL = "This work reads and drafts only: Tako refused this. Do not try another way.";
const RULE = "read-and-draft";

/** Tako's own routes a read-and-draft run may reach. */
const ROUTES: ReadonlySet<string> = new Set([
  "GET /api/internal/session-search",
  "GET /api/internal/session-read",
  "GET /api/internal/read-file",
  "POST /api/internal/tool-output",
  "POST /api/internal/hook",
  "POST /api/internal/connectors/mcp",
  `POST ${SEND_MESSAGE_PATH}`,
]);

/** Named one by one: a read of another app can take a URL and carry the run's text to it. */
const READS: ReadonlySet<string> = new Set([
  "gmail/gmail_search_email", "gmail/gmail_list_threads", "gmail/gmail_get_message", "gmail/gmail_get_thread", "gmail/gmail_get_profile",
  "gmail/gmail_list_drafts", "gmail/gmail_get_draft",
  "googlecalendar/google_calendar_list_events", "googlecalendar/google_calendar_list_calendars", "googlecalendar/google_calendar_get_event",
  "googlecalendar/google_calendar_get_calendar", "googlecalendar/google_calendar_search_events_all_calendars",
  "googlecalendar/google_calendar_find_free_slots", "googlecalendar/google_calendar_find_busy_periods", "googlecalendar/google_calendar_list_recurring_event_instances",
]);
const DRAFT = "gmail/gmail_create_draft";
const REPLY_FIELDS: ReadonlySet<string> = new Set(["thread_id", "receiver", "subject", "body", "body_type"]);

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

export interface ReadAndDraftDeps {
  /** The routine run this conversation belongs to, if any. */
  runFor(threadId: string): RoutineRun | null;
  adapter(instanceId: string): Adapter | undefined;
  stale(event: RequestOpened): boolean;
  decide(row: Omit<DecisionRow, "at">): void;
  release(threadId: string): void;
  /** The run holding these checked items may draft a reply in this thread, to this address. */
  mayDraft(checkKey: string, threadId: string, to: string | undefined): boolean;
  drafted(checkKey: string, threadId: string): void;
}

export interface DraftReply { threadId: string; to?: string }

/** The reply a draft call writes, or null when it is not a reply in one thread to one person. */
export function draftReply(args: unknown): DraftReply | null {
  if (!isRecord(args) || typeof args.thread_id !== "string" || !args.thread_id) return null;
  if (Object.entries(args).some(([field, value]) => !REPLY_FIELDS.has(field) && !isEmpty(value))) return null;
  if (isEmpty(args.receiver)) return { threadId: args.thread_id };
  const [to, ...others] = Array.isArray(args.receiver) ? args.receiver : [args.receiver];
  if (others.length || typeof to !== "string" || /[,;]/.test(to)) return null;
  return { threadId: args.thread_id, to: to.trim() };
}

export function createReadAndDraft(deps: ReadAndDraftDeps) {
  const runOf = (threadId: string): RoutineRun | null => {
    const run = deps.runFor(threadId);
    return run?.access === "read-and-draft" && run.threadId === threadId ? run : null;
  };
  /** This conversation is a read-and-draft run's own, finished or not. */
  const confines = (threadId: string): boolean => runOf(threadId) !== null;
  const refuse = (bot: Pick<Bot, "id" | "name">, threadId: string, tool: string): true => {
    deps.decide({ threadId, botId: bot.id, botName: bot.name, tool, decision: "auto-denied", source: "routine", rule: RULE });
    return true;
  };

  /** True when the request is in a read-and-draft run and was refused here, before any grant or card. */
  function answers(event: RequestOpened, asker: Bot, say: Say): boolean {
    if (!confines(event.threadId)) return false;
    const adapter = deps.adapter(event.providerInstanceId ?? asker.modelSelection.instanceId);
    say({ role: "bot", kind: "activity", tool: { name: `Refused (reads and drafts only): ${event.summary.slice(0, 120)}`, ok: false } });
    deps.decide({ threadId: event.threadId, requestId: event.requestId, botId: asker.id, botName: asker.name, tool: event.tool, summary: event.summary, decision: "auto-denied", source: "routine", rule: RULE });
    const decision = { behavior: event.requestType === "question" ? "answer" as const : "deny" as const, message: READ_AND_DRAFT_REFUSAL };
    void (async () => {
      try {
        if (event.requestId === undefined || !adapter) throw new Error("no request to answer");
        if (await adapter.respondToRequest(event.threadId, event.requestId, decision) === "unavailable") throw new Error("nobody took the answer");
      } catch {
        if (event.turnId && !deps.stale(event)) await adapter?.interruptTurn(event.threadId, event.turnId).catch(() => {});
      }
      if (!deps.stale(event)) deps.release(event.threadId);
    })().catch(() => console.error("[read-and-draft] Could not refuse a request."));
    return true;
  }

  function refusesRoute(bot: Pick<Bot, "id" | "name">, threadId: string, method: string, path: string): boolean {
    const route = `${method} ${path}`;
    return !ROUTES.has(route) && confines(threadId) && refuse(bot, threadId, route);
  }

  function refusesAppCall(bot: Pick<Bot, "id" | "name">, threadId: string, call: AppCall): boolean {
    const run = runOf(threadId);
    if (!run || (READS.has(call.slug) && call.app.effect === "read")) return false;
    const reply = call.slug === DRAFT ? draftReply(call.arguments) : null;
    if (!reply || run.checkKey === undefined || !deps.mayDraft(run.checkKey, reply.threadId, reply.to)) return refuse(bot, threadId, call.slug);
    return false;
  }

  function claimDraft(threadId: string, call: AppCall): boolean {
    const key = runOf(threadId)?.checkKey, reply = call.slug === DRAFT ? draftReply(call.arguments) : null;
    if (key === undefined || !reply) return true;
    if (!deps.mayDraft(key, reply.threadId, reply.to)) return false;
    deps.drafted(key, reply.threadId);
    return true;
  }

  const refusesConnecting = (bot: Pick<Bot, "id" | "name">, threadId: string): boolean => confines(threadId) && refuse(bot, threadId, "connect_apps");

  return { confines, answers, refusesRoute, refusesAppCall, claimDraft, refusesConnecting };
}
