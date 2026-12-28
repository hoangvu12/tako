import type { ServerResponse } from "node:http";

import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { parsePurchaseSummary } from "../../../packages/shared/purchase.ts";
import { CONFIRM_PURCHASE_TOOL, type OutboundHold, type OutboundHoldBot } from "../outbound-hold.ts";
import type { EarlierRefusal, Step, StepDecision } from "../permissions/decide.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { ScriptRun } from "../script-run.ts";
import { PASS } from "./table.ts";

export const CONFIRM_PURCHASE_PATH = "/api/internal/purchase/confirm";

export interface PurchaseRouteDeps {
  hold: Pick<OutboundHold, "confirmPurchase">;
  bot(id: string): OutboundHoldBot | undefined;
  mode(botId: string, threadId: string): TurnMode;
  decide(bot: OutboundHoldBot, threadId: string, step: Step): Promise<StepDecision>;
  refusedBeforeInSchedule(bot: OutboundHoldBot, threadId: string, step: Step): Promise<EarlierRefusal | undefined>;
}

export interface PurchaseRouteContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
  /** The browser session this turn drives, which a confirmation lets finish the purchase. */
  browserSession: string;
  active?: () => boolean;
  script?: Pick<ScriptRun, "alone" | "needsYes" | "refusals">;
}

export function createPurchaseRoutes(deps: PurchaseRouteDeps) {
  return async (ctx: PurchaseRouteContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== CONFIRM_PURCHASE_PATH) return PASS;
    const body = await ctx.readBody().catch(() => null) as Record<string, unknown> | null;
    const bot = deps.bot(ctx.botId);
    if (!bot) return void ctx.json(ctx.res, 404, { error: "no such bot" });
    if (!body || typeof body !== "object") return void ctx.json(ctx.res, 400, { error: "Send {summary}." });
    const parsed = parsePurchaseSummary(body.summary);
    if (!parsed.ok) return void ctx.json(ctx.res, 400, { error: parsed.error });
    const summary = parsed.value, { script, threadId } = ctx;
    const step: Step = { kind: "buy", tool: CONFIRM_PURCHASE_TOOL, target: summary.merchant, input: summary };
    const decide = async (): Promise<StepDecision> => {
      if (!script?.alone) return deps.decide(bot, threadId, step);
      const before = await deps.refusedBeforeInSchedule(bot, threadId, step);
      if (before) script.refusals.push(before);
      return { outcome: "refused", text: before?.text ?? script.needsYes() };
    };
    const answer = await deps.hold.confirmPurchase({ bot, threadId, browserSession: ctx.browserSession, summary, mode: deps.mode(bot.id, threadId), active: ctx.active ?? (() => true), ...(typeof body.order_id === "string" ? { appOrder: body.order_id } : {}), decide });
    if (!answer.ok) return void ctx.json(ctx.res, 409, { error: answer.text });
    return void ctx.json(ctx.res, 200, {
      text: `${answer.approvedCardId ? "The person confirmed this purchase." : "This purchase is confirmed."} Take the final step now, once, then tell the person it is done with the order number if the page shows one.`,
    });
  };
}
