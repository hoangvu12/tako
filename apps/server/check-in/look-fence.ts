// Security invariant: a look is unattended and reads mail and chats from outside beside the person's private data, so
// it may only read. Everything is allow-only:
// - the engine runs at Ask, and the server refuses every request in the look itself, never with a card;
// - of Tako's own routes it reaches only the reads below, the relays to the connected apps and Email, which let only
//   reading calls through, and the one route that hands over the message to the person;
// - no browser, computer, phone, script or other tools are mounted.
import { EMAIL_SLUG } from "../../../packages/shared/email.ts";
import { changesApp, type AppCall } from "../../../packages/shared/app-calls.ts";
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import type { ProviderAdapter } from "../contracts.ts";
import type { DecisionRow } from "../decision-log.ts";
import { CHECK_IN_MESSAGE_PATH } from "../drivers/agents-check-in-tool.ts";
import { EMAIL_INTERNAL_MCP_PATH } from "../email/host.ts";
import { emailError, isEmailRead, isEmailToolName, type EmailToolResult } from "../email/tools.ts";
import { COMMITMENTS_TOPIC } from "../host/commitments.ts";
import type { AllLookNotes } from "./look-notes.ts";

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
type Say = (message: { role: "bot"; kind: "activity"; tool: { name: string; ok: boolean } }) => unknown;
type Bot = { id: string; name: string; modelSelection: { instanceId: string } };

export const LOOK_TOOLS: ReadonlySet<string> = new Set(["agents", "apps", "hooks", "email"]);
export const LOOK_PARTS: ReadonlySet<string> = new Set(["user-profile", "files", "apps", "email", "recall", "memory", "memory-changes"]);
const LOOK_REFUSAL = "A check-in only reads: Tako refused this. Offer it to the person in your message instead.";
const RULE = "check-in";
const TAKO = "Tako";

const ROUTES: ReadonlySet<string> = new Set([
  "GET /api/internal/session-search",
  "GET /api/internal/session-read",
  "GET /api/internal/read-file",
  "GET /api/internal/memory/recall",
  "POST /api/internal/tool-output",
  "POST /api/internal/hook",
  "POST /api/internal/connectors/mcp",
  `POST ${EMAIL_INTERNAL_MCP_PATH}`,
  `POST ${CHECK_IN_MESSAGE_PATH}`,
]);

export interface LookFenceDeps {
  looks: AllLookNotes;
  adapter(instanceId: string): Pick<ProviderAdapter, "respondToRequest" | "interruptTurn"> | undefined;
  stale(event: RequestOpened): boolean;
  decide(row: Omit<DecisionRow, "at">): void;
  release(threadId: string): void;
  appName(app: string): string;
  bots(): ReadonlyArray<{ id: string; name: string }>;
}

export function createLookFence(deps: LookFenceDeps) {
  const { looks } = deps;
  const confines = looks.has;
  const refuse = (bot: Pick<Bot, "id" | "name">, threadId: string, tool: string, shown?: { app: string; action: string }): true => {
    deps.decide({ threadId, botId: bot.id, botName: bot.name, tool, decision: "auto-denied", source: "routine", rule: RULE });
    if (shown) looks.wasRefused(threadId, shown);
    return true;
  };

  async function deny(event: RequestOpened, adapter: ReturnType<LookFenceDeps["adapter"]>): Promise<void> {
    try {
      if (event.requestId === undefined || !adapter) throw new Error("no request to answer");
      const decision = { behavior: event.requestType === "question" ? "answer" as const : "deny" as const, message: LOOK_REFUSAL };
      if (await adapter.respondToRequest(event.threadId, event.requestId, decision) === "unavailable") throw new Error("nobody took the answer");
    } catch {
      if (event.turnId && !deps.stale(event)) await adapter?.interruptTurn(event.threadId, event.turnId).catch(() => {});
    }
    if (!deps.stale(event)) deps.release(event.threadId);
  }

  function answers(event: RequestOpened, asker: Bot, say: Say): boolean {
    if (!confines(event.threadId)) return false;
    const summary = event.summary.slice(0, 120);
    say({ role: "bot", kind: "activity", tool: { name: `Refused (a check-in only reads): ${summary}`, ok: false } });
    refuse(asker, event.threadId, event.tool ?? summary, { app: TAKO, action: summary });
    void deny(event, deps.adapter(event.providerInstanceId ?? asker.modelSelection.instanceId)).catch(() => console.error("[check-in] Could not refuse a request."));
    return true;
  }

  const refusesRoute = (bot: Pick<Bot, "id" | "name">, threadId: string, method: string, path: string): boolean =>
    confines(threadId) && !ROUTES.has(`${method} ${path}`) && refuse(bot, threadId, `${method} ${path}`);

  const refusesAppCall = (bot: Pick<Bot, "id" | "name">, threadId: string, call: AppCall): boolean =>
    confines(threadId) && changesApp(call) && refuse(bot, threadId, call.slug, { app: deps.appName(call.app.id), action: call.app.label });

  function claimDraft(threadId: string, call: AppCall): boolean {
    looks.didRead(threadId, { kind: "app", app: call.app.id, name: deps.appName(call.app.id) });
    return true;
  }

  const refusesConnecting = (bot: Pick<Bot, "id" | "name">, threadId: string): boolean => confines(threadId) && refuse(bot, threadId, "connect_apps");

  function refusedEmail(bot: Pick<Bot, "id" | "name">, threadId: string, body: Record<string, unknown>): EmailToolResult | null {
    const name = body.method === "tools/call" && isRecord(body.params) ? body.params.name : undefined;
    if (!confines(threadId) || !isEmailToolName(name)) return null;
    if (isEmailRead(name)) {
      looks.didRead(threadId, { kind: "app", app: EMAIL_SLUG, name: "Email" });
      return null;
    }
    refuse(bot, threadId, name, { app: "Email", action: name.replace(/^EMAIL_/, "").replaceAll("_", " ").toLowerCase() });
    return emailError(LOOK_REFUSAL);
  }

  /** Call when one of the read routes answered a look. */
  function answered(bot: Pick<Bot, "id" | "name">, threadId: string, path: string, asked: URLSearchParams): void {
    if (path.endsWith("/session-search") || path.endsWith("/session-read")) {
      const wanted = asked.get("bot")?.trim().replace(/^@/, "").toLowerCase();
      const whose = wanted ? deps.bots().find((one) => one.id === wanted || one.name.toLowerCase() === wanted) : bot;
      if (whose) looks.didRead(threadId, { kind: "chat", botId: whose.id, name: whose.name });
    }
    if (path.endsWith("/memory/recall")) looks.didRead(threadId, { kind: "memory" });
    if (path.endsWith("/read-file") && asked.get("path")?.endsWith(`memory/${COMMITMENTS_TOPIC}`)) looks.didRead(threadId, { kind: "promises" });
  }

  return { confines, answers, refusesRoute, refusesAppCall, claimDraft, refusesConnecting, refusedEmail, answered };
}
