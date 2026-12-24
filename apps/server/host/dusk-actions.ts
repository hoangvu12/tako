import type { ServerResponse } from "node:http";
import { z } from "zod";

import { DUSK_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import type { DeviceMovePlan } from "../../../packages/shared/device-move.ts";
import { describeAction, routeCall, searchActions } from "../action-catalog/call.ts";
import { findAction } from "../action-catalog/index.ts";
import type { RouteAnswer, RouteCall } from "../answer-as.ts";
import { doneInWords, findPlaces } from "../app-places.ts";
import { conversationLanguage } from "../server-lines.ts";
import { NOT_ALLOWED, type AskFirstOutcome, type AskFirstRequest } from "../ask-first.ts";
import { DUSK_ACTION_PATH } from "../drivers/agents-manage-tool.ts";
import { staysBehindText } from "../device-move/stays-behind.ts";
import { PASS } from "../routes/table.ts";
import type { RequestAuth } from "../request-auth.ts";

const MAX_ANSWER = 6_000;
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(["secret", "base64"]);

export type NamedKind = "bot" | "conversation" | "computer" | "device" | "engine account";
const NAMED_BY_SEGMENT: Readonly<Record<string, NamedKind>> = {
  bots: "bot", "bot-moves": "bot", "device-moves": "bot", threads: "conversation", tasks: "conversation",
  computers: "computer", devices: "device", instances: "engine account",
};

const NAMED_BY_FIELD: Readonly<Record<string, NamedKind>> = { home: "device", deviceId: "device" };
const PLAN_SHOWN_FIRST: Readonly<Record<string, string>> = { "device-move.start": "device-move.plan", "home.set": "home.plan" };

const bodySchema = z.union([
  z.strictObject({ search: z.string().min(1).max(200) }),
  z.strictObject({ action: z.string().min(1).max(80), input: z.record(z.string(), z.unknown()).default({}), device: z.string().min(1).max(128).optional() }),
]);

export interface ActionDecision { threadId: string; botId: string; botName: string; tool: string; summary: string; asked?: Exclude<AskFirstOutcome, "deny"> }

export interface DuskActionsDeps {
  refusal(botId: string, threadId: string, writesInstructions: boolean, actsAsPerson: boolean): string | null;
  actingAs(threadId: string, generation: string): { auth: RequestAuth; person: boolean } | { refused: string };
  device(nameOrId: string): { id: string; name: string } | undefined;
  nameOf(kind: NamedKind, id: string): string | undefined;
  answer(auth: RequestAuth, call: RouteCall): Promise<RouteAnswer>;
  decided(row: ActionDecision): void;
}

export interface DuskActionsContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: (res: ServerResponse, status: number, body: unknown) => void;
  bot: { id: string; name: string };
  threadId: string;
  generation: string;
  readBody: () => Promise<unknown>;
  ask: (request: AskFirstRequest) => Promise<AskFirstOutcome>;
}

const shown = (name: string, value: unknown) => `${name}: ${HIDDEN_FIELDS.has(name) ? "(hidden)" : JSON.stringify(value).slice(0, 300)}`;
const kindsByParam = (path: string) => new Map([...path.matchAll(/\/([\w-]+)\/:(\w+)/g)].flatMap(([, segment, param]) => NAMED_BY_SEGMENT[segment!] ? [[param!, NAMED_BY_SEGMENT[segment!]!] as const] : []));
const answerText = (answer: RouteAnswer) => (typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body)).slice(0, MAX_ANSWER);
const errorOf = (answer: RouteAnswer) => {
  const error = (answer.body as { error?: unknown } | null)?.error;
  return typeof error === "string" && error.trim() ? error.slice(0, 300) : `It answered ${answer.status}.`;
};

export function createDuskActions(deps: DuskActionsDeps) {
  return {
    async internal(ctx: DuskActionsContext): Promise<typeof PASS | void> {
      if (ctx.path !== DUSK_ACTION_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const parsed = bodySchema.safeParse(await ctx.readBody());
      if (!parsed.success) return ctx.json(ctx.res, 400, { error: "tako_action takes search (words), or action (an id from search) with input and optionally device." });
      const body = parsed.data;
      const reader = { language: conversationLanguage(ctx.threadId), botName: ctx.bot.name };
      if ("search" in body) {
        const found = [...searchActions(body.search).map((action) => describeAction(action, reader)), ...findPlaces(body.search, reader)];
        return ctx.json(ctx.res, 200, { text: found.length ? found.join("\n") : `Nothing matches "${body.search}". Try other words, or search "places" for every place in the app.` });
      }
      const action = findAction(body.action);
      if (!action) return ctx.json(ctx.res, 404, { error: `No Action "${body.action}": search for its id first.` });
      if (action.personOnly) return ctx.json(ctx.res, 403, { error: `${action.title} is the person's to do, never a bot's. Tell them it is in ${doneInWords(action.personOnly.doneIn, reader)}.` });
      const input = action.input.safeParse(body.input);
      if (!input.success) return ctx.json(ctx.res, 400, { error: `${action.id} input: ${z.prettifyError(input.error).slice(0, 600)}` });
      const device = body.device === undefined ? undefined : deps.device(body.device);
      if (body.device !== undefined && !device) return ctx.json(ctx.res, 404, { error: `No device "${body.device}": list them with the device.list Action.` });
      const acting = deps.actingAs(ctx.threadId, ctx.generation);
      if ("refused" in acting) return ctx.json(ctx.res, 403, { error: acting.refused });
      const refused = deps.refusal(ctx.bot.id, ctx.threadId, action.writesInstructions(input.data), acting.person);
      if (refused) return ctx.json(ctx.res, 403, { error: refused });
      const writes = action.method !== "GET";
      const kinds = kindsByParam(action.path);
      const line = (name: string, value: unknown) => {
        const kind = kinds.get(name) ?? NAMED_BY_FIELD[name];
        const named = kind && typeof value === "string" ? deps.nameOf(kind, value) : undefined;
        return named ? `${kind}: ${named}` : shown(name, value);
      };
      const planAction = findAction(PLAN_SHOWN_FIRST[action.id] ?? "");
      const plan = planAction ? await deps.answer(acting.auth, routeCall(planAction, input.data, device?.id)) : null;
      if (plan && plan.status !== 200) return ctx.json(ctx.res, plan.status, { error: `${action.title}: ${errorOf(plan)}` });
      const { staysBehind, confirm } = (plan?.body ?? { staysBehind: [] }) as Partial<DeviceMovePlan> & Pick<DeviceMovePlan, "staysBehind">;
      const change = [...Object.entries(input.data).map(([name, value]) => line(name, value)), ...(device ? [`on: ${device.name}`] : []), ...(staysBehind.length ? [`does not move along:\n${staysBehindText(staysBehind)}`] : [])].join("\n");
      const asked = action.asksFirst(input.data) ? await ctx.ask({ tool: DUSK_ACTION_CARD, subject: action.title, change, ...(staysBehind.length ? { evenWithFullAccess: true } : {}) }) : undefined;
      if (asked === "deny") return ctx.json(ctx.res, 403, { error: NOT_ALLOWED });
      const answer = await deps.answer(acting.auth, routeCall(action, { ...input.data, ...(confirm ? { confirm } : {}) }, device?.id));
      if (answer.status < 200 || answer.status >= 300) return ctx.json(ctx.res, answer.status, { error: `${action.title}: ${errorOf(answer)}` });
      if (writes) deps.decided({ threadId: ctx.threadId, botId: ctx.bot.id, botName: ctx.bot.name, tool: "tako_action", summary: `${action.title}: ${change.replace(/\n/g, "; ")}`, asked });
      return ctx.json(ctx.res, 200, { text: `${action.title}: done.${action.done ? ` ${action.done}` : ""}\n${answerText(answer)}` });
    },
  };
}
