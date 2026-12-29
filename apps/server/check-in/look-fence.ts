// Security invariant: a look is unattended and reads mail and chats from outside beside the person's private data, so
// it may only read. Everything is allow-only, with one way out: in the main bot's turn a change in a connected app or
// Email, a press in the browser and a purchase go on to permissions/decide.ts, which lets them through only under the
// person's own Never ask rule.
// - the engine runs at Ask, and the server refuses every request in the look itself but reading the web, never with a card;
// - of Tako's own routes it reaches only the reads below, the relays to the connected apps and Email, which let only
//   reading calls through, and the routes that end its turn: the helper's hand-in, or the main bot's own list, memory
//   the message to the person, the browser and the confirmation of a purchase;
// - both turns may read the web, so an address they open can carry words out: a known open risk;
// - the browser is mounted only for the main bot, by day, and only when it has a Never ask rule to act under;
// - no computer, phone, script or other tools are mounted.
import { ACTION_KINDS, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import type { CheckInPart, CheckInRead } from "../../../packages/shared/check-in.ts";
import { OWN_TOOL_STEP_PATH } from "../permissions/own-tool.ts";
import { EMAIL_SLUG } from "../../../packages/shared/email.ts";
import { changesApp, type AppCall } from "../../../packages/shared/app-calls.ts";
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import { appMailOf } from "../../../packages/shared/app-mail.ts";
import { messageReviewOf } from "../../../packages/shared/message-review.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import type { ProviderAdapter } from "../contracts.ts";
import { startOfText } from "./look-text.ts";
import type { DecisionRow } from "../decision-log.ts";
import { CHECK_IN_PATHS } from "../drivers/agents-check-in-tool.ts";
import { CONFIRM_PURCHASE_PATH } from "../drivers/agents-purchase-tools.ts";
import type { BrowserStep } from "../browser/step-kind.ts";
import type { Step } from "../permissions/decide.ts";
import { EMAIL_INTERNAL_MCP_PATH } from "../email/host.ts";
import { emailError, isEmailRead, isEmailToolName, type EmailToolResult } from "../email/tools.ts";
import type { AllLookNotes } from "./look-notes.ts";

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
type StepStarted = Extract<RuntimeEvent, { type: "item.started" }>;
type Bot = { id: string; name: string; modelSelection: { instanceId: string } };

const WEB_READING: ReadonlySet<string> = new Set(["WebSearch", "WebFetch"]);
export const LOOK_TOOLS: ReadonlySet<string> = new Set(["agents", "apps", "hooks", "email"]);
export const LOOK_PARTS: ReadonlySet<string> = new Set(["user-profile", "files", "apps", "email", "recall", "memory", "memory-changes"]);
export const LOOK_TOOLS_WITH_BROWSER: ReadonlySet<string> = new Set([...LOOK_TOOLS, "browser"]);
export const LOOK_PARTS_WITH_BROWSER: ReadonlySet<string> = new Set([...LOOK_PARTS, "browser"]);
export const LOOK_REFUSAL = "A check-in only reads: Tako refused this. It is something to report, or to offer the person.";
const RULE = "check-in";
const WEB_STEP = /web_?search|web_?fetch|read_pages/i;
const TAKO = "Tako";

const READING_ROUTES = [
  `POST ${OWN_TOOL_STEP_PATH}`,
  "GET /api/internal/session-search",
  "GET /api/internal/session-read",
  "GET /api/internal/read-file",
  "GET /api/internal/memory/recall",
  "POST /api/internal/tool-output",
  "POST /api/internal/hook",
  "POST /api/internal/connectors/mcp",
  `POST ${EMAIL_INTERNAL_MCP_PATH}`,
  "POST /api/internal/research/web-search-many",
  `POST ${CHECK_IN_PATHS.check_in_read}`,
];
const ROUTES: Readonly<Record<CheckInPart, ReadonlySet<string>>> = {
  helper: new Set([...READING_ROUTES, `POST ${CHECK_IN_PATHS.check_in_hand_in}`]),
  "main-bot": new Set([...READING_ROUTES, "POST /api/internal/memory", "POST /api/internal/browser/mcp", `POST ${CONFIRM_PURCHASE_PATH}`, `POST ${CHECK_IN_PATHS.check_in_list}`, `POST ${CHECK_IN_PATHS.check_in_message}`]),
};

export interface LookFenceDeps {
  looks: AllLookNotes;
  adapter(instanceId: string): Pick<ProviderAdapter, "respondToRequest" | "interruptTurn"> | undefined;
  stale(event: RequestOpened): boolean;
  decide(row: Omit<DecisionRow, "at">): void;
  release(threadId: string): void;
  appName(app: string): string;
  bots(): ReadonlyArray<{ id: string; name: string }>;
}

const siteOf = (page: string): string => {
  const [address = ""] = page.split(" ");
  return URL.canParse(address) ? new URL(address).host.replace(/^www\./, "") : "Web";
};

const emailAction = (tool: string): string => tool.replace(/^EMAIL_/, "").replaceAll("_", " ").toLowerCase();

export function shownStep({ kind, app, target, tool, click }: Step): { app: string; action: string } {
  if (click) return { app: siteOf(click.page), action: click.button };
  return { app: app ?? (kind === "buy" && target ? target : "Email"), action: kind === "buy" ? "Purchase" : target ?? emailAction(tool) };
}

function webRead(asked: string): CheckInRead {
  const site = /https?:\/\/(?:www\.)?([^/\s"'?#]+)/i.exec(asked)?.[1];
  return { kind: "app", app: "web", name: site ?? "Web" };
}

export function createLookFence(deps: LookFenceDeps) {
  const { looks } = deps;
  const confines = looks.isLookThread;
  const refuse = (bot: Pick<Bot, "id" | "name">, threadId: string, tool: string, shown?: { app: string; action: string }): true => {
    deps.decide({ threadId, botId: bot.id, botName: bot.name, tool, decision: "auto-denied", source: "routine", rule: RULE });
    if (shown) looks.wasRefused(threadId, shown);
    return true;
  };

  async function settle(event: RequestOpened, adapter: ReturnType<LookFenceDeps["adapter"]>, behavior: "allow" | "answer" | "deny"): Promise<void> {
    try {
      if (event.requestId === undefined || !adapter) throw new Error("no request to answer");
      const decision = behavior === "allow" ? { behavior } : { behavior, message: LOOK_REFUSAL, byTako: true as const };
      if (await adapter.respondToRequest(event.threadId, event.requestId, decision) === "unavailable") throw new Error("nobody took the answer");
    } catch {
      if (event.turnId && !deps.stale(event)) await adapter?.interruptTurn(event.threadId, event.turnId).catch(() => {});
    }
    if (!deps.stale(event)) deps.release(event.threadId);
  }

  function answers(event: RequestOpened, asker: Bot): boolean {
    if (!confines(event.threadId)) return false;
    const summary = event.summary.slice(0, 120), readsWeb = event.requestType === "permission" && WEB_READING.has(event.tool);
    if (readsWeb) looks.didRead(event.threadId, webRead(event.summary));
    else refuse(asker, event.threadId, event.tool ?? summary, { app: TAKO, action: summary });
    const behavior = readsWeb ? "allow" : event.requestType === "question" ? "answer" : "deny";
    void settle(event, deps.adapter(event.providerInstanceId ?? asker.modelSelection.instanceId), behavior).catch(() => console.error("[check-in] Could not answer a request."));
    return true;
  }

  function refusesRoute(bot: Pick<Bot, "id" | "name">, threadId: string, method: string, path: string): boolean {
    const part = looks.partOf(threadId);
    return part !== undefined && !ROUTES[part].has(`${method} ${path}`) && refuse(bot, threadId, `${method} ${path}`);
  }

  const refusesOwnStep = (bot: Pick<Bot, "id" | "name">, threadId: string, tool: string, kind: ActionKind): boolean =>
    confines(threadId) && ACTION_KINDS[kind].asks !== "never" && refuse(bot, threadId, tool);

  const refusesAppCall = (bot: Pick<Bot, "id" | "name">, threadId: string, call: AppCall): boolean =>
    confines(threadId) && changesApp(call) && (call.app.raw === true || looks.partOf(threadId) === "helper") && refuse(bot, threadId, call.slug, { app: deps.appName(call.app.id), action: call.app.label });

  function claimDraft(threadId: string, call: AppCall): boolean {
    if (!changesApp(call)) looks.didRead(threadId, { kind: "app", app: call.app.id, name: deps.appName(call.app.id) });
    return true;
  }

  const appCallDone = (threadId: string, call: AppCall, how: "done" | "unknown"): void => {
    const mail = appMailOf(call)?.review, message = messageReviewOf([call]), to = mail?.to.join(", ") || message?.to, said = startOfText(mail?.body ?? message?.text ?? "");
    if (changesApp(call)) looks.did(threadId, { kind: "acted", app: deps.appName(call.app.id), action: call.app.label, ...(to ? { to } : {}), ...(said ? { said } : {}), ...(how === "unknown" ? { isUnsure: true } : {}) });
  };

  const pressed = (threadId: string, { page, button }: BrowserStep, isSure: boolean): void =>
    looks.did(threadId, { kind: "acted", app: siteOf(page), action: button ?? "Press", ...(isSure ? {} : { isUnsure: true }) });

  const notPressed = (threadId: string, { page, button }: BrowserStep): void => looks.wasRefused(threadId, { app: siteOf(page), action: button ?? "Press" });

  const refusesConnecting = (bot: Pick<Bot, "id" | "name">, threadId: string): boolean => confines(threadId) && refuse(bot, threadId, "connect_apps");

  function refusedEmail(bot: Pick<Bot, "id" | "name">, threadId: string, body: Record<string, unknown>): EmailToolResult | null {
    const name = body.method === "tools/call" && isRecord(body.params) ? body.params.name : undefined;
    if (!confines(threadId) || !isEmailToolName(name)) return null;
    if (isEmailRead(name)) {
      looks.didRead(threadId, { kind: "app", app: EMAIL_SLUG, name: "Email" });
      return null;
    }
    if (looks.partOf(threadId) === "main-bot") return null;
    refuse(bot, threadId, name, { app: "Email", action: emailAction(name) });
    return emailError(LOOK_REFUSAL);
  }

  function emailDone(threadId: string, body: Record<string, unknown>, result: unknown): void {
    const name = body.method === "tools/call" && isRecord(body.params) ? body.params.name : undefined;
    if (!isEmailToolName(name) || isEmailRead(name) || !isRecord(result) || result.isError === true) return;
    const { to, text } = isRecord(body.params) && isRecord(body.params.arguments) ? body.params.arguments : {}, said = typeof text === "string" && startOfText(text), receivers = [to].flat().filter((one) => typeof one === "string").join(", ");
    looks.did(threadId, { kind: "acted", app: "Email", action: emailAction(name), ...(receivers ? { to: receivers } : {}), ...(said ? { said } : {}) });
  }

  function noteAnsweredRoute(bot: Pick<Bot, "id" | "name">, threadId: string, path: string, asked: URLSearchParams): void {
    if (path.endsWith("/session-search") || path.endsWith("/session-read")) {
      const wanted = asked.get("bot")?.trim().replace(/^@/, "").toLowerCase();
      const whose = wanted ? deps.bots().find((one) => one.id === wanted || one.name.toLowerCase() === wanted) : bot;
      if (whose) looks.didRead(threadId, { kind: "chat", botId: whose.id, name: whose.name });
    }
    if (path.endsWith("/memory/recall")) looks.didRead(threadId, { kind: "memory" });
  }

  function noteStep({ threadId, title = "", input = "" }: Pick<StepStarted, "threadId" | "title" | "input">): void {
    if (WEB_STEP.test(title)) looks.didRead(threadId, webRead(input));
  }

  return { confines, answers, refusesRoute, refusesOwnStep, refusesAppCall, claimDraft, appCallDone, pressed, notPressed, refusesConnecting, refusedEmail, emailDone, noteAnsweredRoute, noteStep };
}
