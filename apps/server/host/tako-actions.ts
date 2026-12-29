import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { z } from "zod";

import { ACTION_KINDS, type ActionKind } from "../../../packages/shared/action-kinds.ts";
import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { TAKO_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import { liveCardKind } from "../../../packages/shared/live-approval.ts";
import { normalizeReaction, reactionAnswer } from "../../../packages/shared/reactions.ts";
import type { ScriptListItem, ScriptListWhat } from "../../../packages/shared/script-list.ts";
import type { DeviceMovePlan } from "../../../packages/shared/device-move.ts";
import type { OptionCardData, WireMessage } from "../../../packages/shared/wire.ts";
import type { SettingChange, SettingsChange } from "../../../packages/shared/settings-change.ts";
import { describeAction, routeCall, searchActions } from "../action-catalog/call.ts";
import { findAction } from "../action-catalog/index.ts";
import type { Action } from "../action-catalog/action.ts";
import type { RouteAnswer, RouteCall } from "../answer-as.ts";
import { doneInWords, findPlaces } from "../app-places.ts";
import { isRefusal, refusalOf, type AskFirstGo, type AskFirstOutcome, type AskFirstRequest } from "../ask-first.ts";
import { oneLine } from "./text-clip.ts";
import { TAKO_ACTION_PATH } from "../drivers/agents-manage-tool.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { staysBehindText } from "../device-move/stays-behind.ts";
import { policyFor } from "../device-bots/policy.ts";
import { PASS } from "../routes/table.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { finishesAfterItsAnswer, finishingAfterTheirAnswerLast, changesPermissions, groupedByPlace, changesWhatTheBotMayDo, isAlreadySo, putBackRows, same, settingsInWords, type SettingsCards, type SettingStep } from "./settings-card.ts";
import { allowedByPerson, type RequestAuth } from "../request-auth.ts";

const MAX_ANSWER = 12_000;
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(["secret", "base64", "pairingLink"]);

export type NamedKind = "bot" | "conversation" | "computer" | "device" | "engine account" | "fact" | "automation" | "login" | "saved secret" | "project";
const NAMED_BY_SEGMENT: Readonly<Record<string, NamedKind>> = {
  bots: "bot", "bot-moves": "bot", "device-moves": "bot", threads: "conversation", tasks: "conversation",
  computers: "computer", devices: "device", instances: "engine account", "bot-files": "bot", facts: "fact",
  webhooks: "automation", routines: "automation", logins: "login", "saved-secrets": "saved secret", projects: "project",
};

const NAMED_BY_FIELD: Readonly<Record<string, NamedKind>> = { home: "device", deviceId: "device", conversation: "conversation" };
const IN_THE_ASKING_CHAT: ReadonlySet<string> = new Set(["backup.make"]);
const SAYS_WHICH_BOT_ASKED: ReadonlySet<string> = new Set(["skill.edit-file", "skill.roll-back"]);
const PLAN_SHOWN_FIRST: Readonly<Record<string, string>> = { "device-move.start": "device-move.plan", "home.set": "home.plan" };

const PUTS_A_BOT_ON_A_DEVICE: Readonly<Record<string, { bot?: string; device: string; takesItAway?: true }>> = {
  "device-thread.start": { bot: "id", device: "device" }, "device-move.start": { bot: "botId", device: "deviceId", takesItAway: true }, "bot.create-on-device": { device: "onDevice" }, "home.set": { device: "home" },
};
const REACHES_FILES_OR_TOOLS_THERE: ReadonlySet<string> = new Set([
  "bot.set-cwd", "thread.create-with-cwd", "thread.reference-files", "msg.file", "msg.file-preview", "storage.clean-chat", "mcp.add", "browser-sites", "browser-sites.sign-out",
]);

const callSchema = z.strictObject({ action: z.string().min(1).max(80), input: z.record(z.string(), z.unknown()).default({}), device: z.string().min(1).max(128).optional() });
const bodySchema = z.union([
  z.strictObject({ search: z.string().min(1).max(200) }),
  callSchema,
  z.strictObject({ changes: z.array(callSchema).min(1).max(20) }),
]);
const CHANGED_WHILE_ASKING = "It was changed while the card waited for an answer, so it was left as it is now.";
const HELD_FOR_THE_END = "Queued, not done yet: the person sees it on one card when the script finishes.";
const COUNTED_AS: Readonly<Record<string, ScriptListWhat>> = { "memory.forget": "facts", "memory.forget-many": "facts", "bot.delete": "bots", "thread.delete": "chats" };
const LISTS_FACTS_IN: Readonly<Record<string, string>> = { "memory.forget-many": "ids" };
const FACT_CHARS = 120;
const ANSWERS_A_CARD = "A 👍 or 👎 on a card is the person's answer to it, never a bot's.";

export interface HeldAction extends ScriptListItem { kind: "action"; action: string; input: Record<string, unknown>; device?: string; staysBehind: string; settingsWere?: SettingChange[] }

interface PreparedCall extends SettingStep { worksOn: readonly string[]; staysBehind: DeviceMovePlan["staysBehind"]; confirm?: string; askedBy?: { botId: string }; title: string }
type Prepared = PreparedCall | { status: number; error: string };

export interface GoneForGood { kind: ActionKind; title: string; change: string }

export interface ActionDecision { threadId: string; botId: string; botName: string; tool: string; summary: string; asked?: AskFirstGo; gone?: GoneForGood }

export interface TakoActionsDeps {
  actingAs(): RequestAuth;
  device(nameOrId: string): { id: string; name: string } | undefined;
  nameOf(kind: NamedKind, id: string): string | undefined;
  ownerOf(kind: NamedKind, id: string, botId: string): string | undefined;
  answer(auth: RequestAuth, call: RouteCall): Promise<RouteAnswer>;
  decided(row: ActionDecision): void;
  card(threadId: string, requestId: string): OptionCardData | undefined;
  enterComputer(botId: string, threadId: string, deviceId: string): Promise<string | null>;
  mayReadOn(botId: string, threadId: string, deviceId: string): Promise<boolean>;
  holderOf(subject: "bot" | "thread", id: string): Promise<string | undefined>;
  livesOn(deviceId: string, asked: { bot: string } | { thread: string }): Promise<boolean>;
  settings: Pick<SettingsCards, "rowsOf" | "rowsAsSavedNow">;
  showChangedSettings(bot: { id: string; name: string }, threadId: string, cardRequestId: string, change: SettingsChange): void;
  showDeletedBot(by: { id: string; name: string }, threadId: string, cardRequestId: string, deleted: { name: string }): void;
}

export interface TakoActionsContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: (res: ServerResponse, status: number, body: unknown) => void;
  bot: { id: string; name: string };
  threadId: string;
  generation: string;
  readBody: () => Promise<unknown>;
  mode?: TurnMode;
  ask: (request: AskFirstRequest, forScriptEnd?: () => HeldAction[]) => Promise<AskFirstOutcome | "queued">;
  withStoredAvatar: (auth: RequestAuth, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

const shown = (name: string, value: unknown) => `${name}: ${HIDDEN_FIELDS.has(name) ? "(hidden)" : JSON.stringify(value).slice(0, 300)}`;
const kindsByParam = (path: string) => new Map([...path.matchAll(/\/([\w-]+)\/:(\w+)/g)].flatMap(([, segment, param]) => NAMED_BY_SEGMENT[segment!] ? [[param!, NAMED_BY_SEGMENT[segment!]!] as const] : []));
const answerText = (answer: RouteAnswer) => (typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body)).slice(0, MAX_ANSWER);
const errorOf = (answer: RouteAnswer) => {
  const error = (answer.body as { error?: unknown } | null)?.error;
  return typeof error === "string" && error.trim() ? error.slice(0, 300) : `It answered ${answer.status}.`;
};

const readerOf = ({ threadId, bot }: Pick<TakoActionsContext, "threadId" | "bot">) => ({ language: conversationLanguage(threadId), botName: bot.name });

export function createTakoActions(deps: TakoActionsDeps) {
  async function computersOf(action: Action, input: Record<string, unknown>, device: string | undefined): Promise<Array<{ on: string; subject: { bot: string } | { thread: string } }>> {
    const found = policyFor(action.method, action.path);
    const fields = found?.policy.to === "owner" ? found.policy.by : found?.policy.to === "several" ? found.policy.names ?? [] : [];
    const ids = (values: unknown[]) => values.flat().filter((id): id is string => typeof id === "string");
    const named = (subject: "bot" | "thread") => ids(fields.filter((field) => field.subject === subject).map((field) => input[field.in === "path" ? found!.params[field.field]!.replace(/^:/, "") : field.field]));
    const threads = [...new Set([...named("thread"), ...ids([input.threadId, input.threadIds])])].map((thread) => ({ thread })), bots = named("bot").map((bot) => ({ bot }));
    for (const subjects of [threads, bots]) {
      const held = await Promise.all(subjects.map(async (subject) => ({ subject, on: device ?? await ("bot" in subject ? deps.holderOf("bot", subject.bot) : deps.holderOf("thread", subject.thread)) })));
      const known = held.flatMap(({ subject, on }) => (on ? [{ subject, on }] : []));
      if (known.length) return known;
    }
    return [];
  }

  async function computersWorkedOn(action: Action, input: Record<string, unknown>, device: string | undefined): Promise<string[]> {
    const put = PUTS_A_BOT_ON_A_DEVICE[action.id];
    if (put) {
      const leaves = put.takesItAway && put.bot ? await deps.holderOf("bot", String(input[put.bot])) : undefined;
      return [leaves, deps.device(String(input[put.device]))?.id].filter((id): id is string => id !== undefined);
    }
    const computers = await computersOf(action, input, device);
    if (!computers.length) return device ? [device] : [];
    for (const { on, subject } of computers) if (REACHES_FILES_OR_TOOLS_THERE.has(action.id) || !await deps.livesOn(on, subject)) return [on];
    return [];
  }

  const keptOffNow = async ({ bot, threadId }: Pick<TakoActionsContext, "bot" | "threadId">, calls: ReadonlyArray<Pick<PreparedCall, "action" | "worksOn">>): Promise<string | null> => {
    for (const { action, deviceId } of calls.flatMap(({ action, worksOn }) => worksOn.map((deviceId) => ({ action, deviceId })))) {
      const refusal = await deps.enterComputer(bot.id, threadId, deviceId).catch((error: unknown) => {
        throw error instanceof DeviceLinkError && action.method !== "GET" ? new DeviceLinkError(error.status, `${error.message} Nothing was changed.`) : error;
      });
      if (refusal) return refusal;
    }
    return null;
  };

  async function onlyWhere<Row>(rows: Row[], shown: (row: Row) => Promise<boolean>): Promise<Row[]> {
    const kept = await Promise.all(rows.map(shown));
    return rows.filter((_, at) => kept[at]);
  }

  async function onlyComputersItMayRead({ bot, threadId: chat }: Pick<TakoActionsContext, "bot" | "threadId">, { id }: Action, answer: RouteAnswer): Promise<RouteAnswer> {
    const asked = new Map<string, Promise<boolean>>();
    const mayRead = (deviceId: string) => {
      const answered = asked.get(deviceId) ?? deps.mayReadOn(bot.id, chat, deviceId);
      asked.set(deviceId, answered);
      return answered;
    };
    if (id === "search") {
      const { hits, ...rest } = answer.body as { hits: Array<{ threadId: string }> };
      return { ...answer, body: { ...rest, hits: await onlyWhere(hits, async ({ threadId }) => {
        const on = await deps.holderOf("thread", threadId);
        return !on || await mayRead(on) || await deps.livesOn(on, { thread: threadId });
      }) } };
    }
    if (id === "storage.bot-files") {
      const { bots, ...rest } = answer.body as { bots: Array<{ device?: { id: string } }> };
      return { ...answer, body: { ...rest, bots: await onlyWhere(bots, async ({ device }) => !device || await mayRead(device.id)) } };
    }
    return answer;
  }

  async function prepare(ctx: Pick<TakoActionsContext, "bot" | "threadId" | "withStoredAvatar">, call: z.output<typeof callSchema>, auth: RequestAuth): Promise<Prepared> {
    const action = findAction(call.action);
    if (!action) return { status: 404, error: `No Action "${call.action}": search for its id first.` };
    if (action.personOnly) return { status: 403, error: `${action.title} is the person's to do, never a bot's. Tell them it is in ${doneInWords(action.personOnly.doneIn, readerOf(ctx))}.` };
    const input = action.input.safeParse(call.input);
    if (!input.success) return { status: 400, error: `${action.id} input: ${z.prettifyError(input.error).slice(0, 600)}` };
    const device = call.device === undefined ? undefined : deps.device(call.device);
    if (call.device !== undefined && !device) return { status: 404, error: `No device "${call.device}": list them with the device.list Action.` };
    const worksOn = await computersWorkedOn(action, input.data, device?.id);
    const keptOff = await keptOffNow(ctx, [{ action, worksOn }]);
    if (keptOff) return { status: 403, error: keptOff };
    if (action.id === "bot.set-avatar") {
      try {
        input.data = await ctx.withStoredAvatar(auth, input.data);
      } catch (error) {
        const { status = 500, message } = error as Error & { status?: number };
        return { status, error: `${action.id}: ${message}` };
      }
    }
    if (action.id === "msg.react" && reactionAnswer(normalizeReaction(input.data.emoji)) && await mayBeCard(auth, input.data, device?.id)) return { status: 403, error: ANSWERS_A_CARD };
    const planAction = findAction(PLAN_SHOWN_FIRST[action.id] ?? "");
    const plan = planAction ? await deps.answer(auth, routeCall(planAction, input.data, device?.id)) : null;
    if (plan && plan.status !== 200) return { status: plan.status, error: `${action.title}: ${errorOf(plan)}` };
    const { staysBehind, confirm } = (plan?.body ?? { staysBehind: [] }) as Partial<DeviceMovePlan> & Pick<DeviceMovePlan, "staysBehind">;
    return { action, input: { ...input.data, ...(IN_THE_ASKING_CHAT.has(action.id) ? { botId: ctx.bot.id, threadId: ctx.threadId } : {}) }, title: action.title, staysBehind, worksOn, ...(confirm ? { confirm } : {}), ...(SAYS_WHICH_BOT_ASKED.has(action.id) ? { askedBy: { botId: ctx.bot.id } } : {}), ...(device ? { device } : {}) };
  }

  async function mayBeCard(auth: RequestAuth, { id, messageId }: Record<string, unknown>, device?: string): Promise<boolean> {
    const { body } = await deps.answer(auth, routeCall(findAction("thread.messages")!, { id, around: messageId, limit: 1 }, device));
    const target = (body as { messages?: WireMessage[] } | null)?.messages?.find((message) => message.id === messageId);
    return !target || liveCardKind(target.card) !== null;
  }

  const run = (auth: RequestAuth, { action, input, device, confirm, askedBy }: PreparedCall) => deps.answer(auth, routeCall(action, { ...input, ...(confirm ? { confirm } : {}), ...askedBy }, device?.id));
  const went = (answer: RouteAnswer) => answer.status >= 200 && answer.status < 300;
  const leftBehind = (calls: readonly PreparedCall[]) => calls.flatMap(({ staysBehind }) => (staysBehind.length ? [`Does not move along:\n${staysBehindText(staysBehind)}`] : [])).join("\n");

  const factsListedIn = ({ action, input }: Pick<PreparedCall, "action" | "input">): string[] | undefined => {
    const ids = input[LISTS_FACTS_IN[action.id] ?? ""];
    return Array.isArray(ids) ? ids.flatMap((id) => { const fact = deps.nameOf("fact", String(id)); return fact ? [oneLine(fact, FACT_CHARS)] : []; }) : undefined;
  };

  const belongsTo = ({ action, input }: Pick<PreparedCall, "action" | "input">, botId: string): string | undefined =>
    [...kindsByParam(action.path)].map(([param, kind]) => deps.ownerOf(kind, String(input[param]), botId)).find((owner) => owner !== undefined);

  function changeInWords({ action, input, device, staysBehind }: PreparedCall, factText = false): string {
    const kinds = kindsByParam(action.path), listed = factsListedIn({ action, input });
    const line = (name: string, value: unknown) => {
      if (listed && name === LISTS_FACTS_IN[action.id]) return [`facts: ${listed.length}`, ...(factText ? listed.map((fact) => `fact: ${fact}`) : [])];
      if (name === "threadIds" && Array.isArray(value)) return [`conversations: ${value.map((id) => deps.nameOf("conversation", String(id)) ?? id).join(", ")}`];
      const kind = kinds.get(name) ?? NAMED_BY_FIELD[name];
      if (kind === "fact" && factText) {
        const fact = deps.nameOf(kind, String(value));
        return fact ? [`fact: ${oneLine(fact, FACT_CHARS)}`] : [];
      }
      const named = kind && kind !== "fact" && typeof value === "string" ? deps.nameOf(kind, value) : undefined;
      return [named ? `${kind}: ${named}` : shown(name, value)];
    };
    return [...Object.entries(input).flatMap(([name, value]) => line(name, value)), ...(device ? [`on: ${device.name}`] : []), ...(staysBehind.length ? [`does not move along:\n${staysBehindText(staysBehind)}`] : [])].join("\n");
  }

  function conversationsDeletedBy({ action, input }: Pick<PreparedCall, "action" | "input">): { count: number; name: string } | undefined {
    const count = action.id === "thread.delete" ? 1 : action.id === "thread.delete-many" && Array.isArray(input.threadIds) ? input.threadIds.length : 0;
    const name = count ? deps.nameOf("bot", String(input.id)) : undefined;
    return name ? { count, name } : undefined;
  }

  function threadMoveOf({ action, input }: Pick<PreparedCall, "action" | "input">, inChat?: string): { device: string; thread?: string } | undefined {
    if (action.id !== "thread.move-to-device") return undefined;
    const device = String(input.device), threadId = String(input.threadId);
    return { device: deps.device(device)?.name ?? device, ...(threadId === inChat ? {} : { thread: deps.nameOf("conversation", threadId) ?? threadId }) };
  }

  function subjectOf(call: Pick<PreparedCall, "action" | "input">, language: string | undefined, inChat: string): string {
    const deleted = conversationsDeletedBy(call);
    if (deleted) return serverLine(language, deleted.count === 1 ? "server.approval.deleteConversation" : "server.approval.deleteConversations", deleted);
    const moves = threadMoveOf(call, inChat);
    if (moves) return serverLine(language, moves.thread ? "server.approval.moveConversation" : "server.approval.moveThisThread", { device: moves.device, title: moves.thread ?? "" });
    const bot = call.action.id === "bot.delete" ? deps.nameOf("bot", String(call.input.id)) : undefined;
    return bot ? serverLine(language, "server.approval.deleteBotNamed", { name: bot }) : call.action.title;
  }

  function goneAfter(call: PreparedCall, language: string | undefined): GoneForGood | undefined {
    const { cannotUndo, kind } = call.action, deleted = conversationsDeletedBy(call);
    if (!cannotUndo || kind === "delete-bot") return undefined;
    return { kind, title: deleted ? serverLine(language, deleted.count === 1 ? "server.done.deletedConversation" : "server.done.deletedConversations", deleted) : cannotUndo, change: changeInWords(call, true) };
  }

  function held({ action, input, device, staysBehind }: PreparedCall, words: Pick<ScriptListItem, "title" | "text" | "bot">): HeldAction {
    const what = COUNTED_AS[action.id] ?? "changes", kinds = kindsByParam(action.path), names = factsListedIn({ action, input });
    const named = Object.fromEntries([...kinds].flatMap(([param, kind]) => { const name = deps.nameOf(kind, String(input[param])); return name ? [[kind, name]] : []; }));
    const bot = kinds.get("id") === "bot" && named.bot ? { id: String(input.id), name: named.bot } : undefined;
    const name = what === "facts" ? named.fact && oneLine(named.fact, FACT_CHARS) : what === "bots" ? named.bot : what === "chats" ? named.conversation : undefined;
    return { kind: "action", what, action: action.id, input, ...(device ? { device: device.id } : {}), staysBehind: staysBehindText(staysBehind), ...(bot ? { bot } : {}), ...(name ? { name } : {}), ...(names ? { names } : {}), ...words };
  }

  const logDone = ({ bot, threadId }: Pick<TakoActionsContext, "bot" | "threadId">, { title }: PreparedCall, change: string, asked: ActionDecision["asked"], gone?: GoneForGood) =>
    deps.decided({ threadId, botId: bot.id, botName: bot.name, tool: "tako_action", summary: `${title}: ${change.replace(/\n/g, "; ")}`, asked, ...(gone ? { gone } : {}) });

  async function runOne(ctx: TakoActionsContext, call: PreparedCall, auth: RequestAuth) {
    const { action, input, staysBehind } = call;
    const undone = action.id === "thread.undo" ? deps.card(String(input.id), String(input.requestId)) : undefined;
    const unseen = action.id === "thread.undo" && !undone && call.device !== undefined;
    const kind = (action.id === "thread.undo" && !undone) || putBackRows(undone?.settingsChange?.rows ?? []).some(changesPermissions) ? "permission-rule" : action.kind;
    const change = undone ? `${undone.title}\n${undone.subtitle}` : changeInWords(call);
    const leftThere = staysBehindText(staysBehind), belongsToBot = belongsTo(call, ctx.bot.id), namesIt = !belongsToBot || change.includes(`bot: ${belongsToBot}`);
    const askEachTime = staysBehind.length > 0 || unseen;
    const deletedName = action.id === "bot.delete" ? deps.nameOf("bot", String(input.id)) : undefined, requestId = randomUUID();
    const request: AskFirstRequest = {
      tool: TAKO_ACTION_CARD, kind, subject: subjectOf(call, conversationLanguage(ctx.threadId), ctx.threadId), change: threadMoveOf(call) ? serverLine(conversationLanguage(ctx.threadId), "server.approval.moveThreadCarries") : `${undone ? change : changeInWords(call, true)}${namesIt ? "" : `\nbelongs to: ${belongsToBot}`}`, ...(belongsToBot ? { belongsToBot } : {}), input: { action: action.id, ...input, ...(leftThere ? { doesNotMoveAlong: leftThere } : {}), ...(call.device ? { on: call.device.name } : {}) },
      ...(call.device ? { identity: call.device.id } : {}),
      ...(askEachTime ? {} : { oncePerScript: action.id }),
      ...(deletedName ? { requestId } : {}),
    };
    const asksFirst = action.asksFirst(input) || (ctx.mode === "read-only" && action.method !== "GET"), gone = goneAfter(call, conversationLanguage(ctx.threadId));
    const asked = asksFirst ? await ctx.ask(request, action.answerNeeded ? undefined : () => [held(call, { title: action.title, text: request.change })]) : undefined;
    if (asked === "queued") return ctx.json(ctx.res, 200, { text: HELD_FOR_THE_END, data: { queued: true } });
    if (isRefusal(asked)) return ctx.json(ctx.res, 403, { error: refusalOf(asked) });
    const keptOff = asksFirst ? await keptOffNow(ctx, [call]) : null;
    if (keptOff) return ctx.json(ctx.res, 403, { error: keptOff });
    const addsAllowedRule = action.id === "permissions.propose-rule" && (asked === "allow" || asked === "allowed-by-full-access");
    const ran = await run(addsAllowedRule ? allowedByPerson(auth) : auth, call);
    if (!went(ran)) return ctx.json(ctx.res, ran.status, { error: `${action.title}: ${errorOf(ran)}` });
    const answer = await onlyComputersItMayRead(ctx, action, ran);
    if (action.method !== "GET") logDone(ctx, call, change, asked, gone);
    if (deletedName) deps.showDeletedBot(ctx.bot, ctx.threadId, requestId, { name: deletedName });
    return ctx.json(ctx.res, 200, { text: `${action.title}: done.${action.done ? ` ${action.done}` : ""}\n${answerText(answer)}`, data: answer.body });
  }

  function heldSetting({ bot, threadId }: TakoActionsContext, call: PreparedCall, rows: SettingChange[]): HeldAction {
    const { title, subtitle } = settingsInWords({ rows, byBotId: bot.id }, conversationLanguage(threadId)), owner = rows[0]?.owner;
    return { ...held(call, { title: title.replace(/\?$/, ""), text: subtitle, ...(owner ? { bot: owner } : {}) }), settingsWere: rows };
  }

  async function runHeldSetting(auth: RequestAuth, threadId: string, call: PreparedCall, were: readonly SettingChange[]): Promise<RouteAnswer> {
    const rows = await deps.settings.rowsOf([call], auth);
    if (!Array.isArray(rows) || rows[0]!.some((row, index) => !same(row.from, were[index]!.from))) return { status: 409, body: { error: CHANGED_WHILE_ASKING } };
    return run(allowedByPerson(auth.kind === "loopback" ? { ...auth, askedInThread: threadId } : auth), call);
  }

  async function changeSettings(ctx: TakoActionsContext, calls: readonly PreparedCall[], perCall: SettingChange[][], auth: RequestAuth) {
    const requestId = randomUUID(), leavesBehind = leftBehind(calls);
    const extra = { byBotId: ctx.bot.id, ...(leavesBehind ? { leavesBehind } : {}) };
    const wanted: SettingsChange = { rows: groupedByPlace(perCall.flat()), ...extra };
    if (wanted.rows.every(isAlreadySo)) return ctx.json(ctx.res, 200, { text: `Nothing to change:\n${settingsInWords(wanted, undefined).subtitle}` });
    const words = settingsInWords(wanted, conversationLanguage(ctx.threadId));
    const widens = changesWhatTheBotMayDo(wanted.rows);
    const asking = calls.filter(({ action, input }) => action.asksFirst(input)), firstToAsk = asking.find(({ action }) => ACTION_KINDS[action.kind].asks === "card") ?? asking[0], mustAsk = widens || firstToAsk !== undefined || ctx.mode === "read-only", goesOnAfterwards = leavesBehind || wanted.rows.some(finishesAfterItsAnswer);
    const request: AskFirstRequest = {
      tool: TAKO_ACTION_CARD, kind: firstToAsk?.action.kind ?? "access-setting", subject: words.title, change: words.subtitle, requestId, settingsChange: wanted, input: calls.map(({ action, input, device }) => ({ action: action.id, ...input, ...(device ? { on: device.name } : {}) })),
      ...(leavesBehind ? {} : { oncePerScript: JSON.stringify([[...new Set(wanted.rows.map(({ setting }) => setting))].sort(), widens]) }),
    };
    const asked = mustAsk ? await ctx.ask(request, goesOnAfterwards ? undefined : () => calls.map((call, index) => heldSetting(ctx, call, perCall[index]!))) : undefined;
    if (asked === "queued") return ctx.json(ctx.res, 200, { text: HELD_FOR_THE_END, data: { queued: true } });
    if (isRefusal(asked)) return ctx.json(ctx.res, 403, { error: refusalOf(asked) });
    const keptOff = mustAsk ? await keptOffNow(ctx, calls) : null;
    if (keptOff) return ctx.json(ctx.res, 403, { error: keptOff });
    const afterTheirAnswer = asked === "allow" ? await deps.settings.rowsOf(calls, auth) : perCall;
    const leftAlone = (index: number): RouteAnswer | undefined => {
      if ("unread" in afterTheirAnswer) return { status: afterTheirAnswer.unread.status, body: afterTheirAnswer.unread };
      const changed = Array.isArray(afterTheirAnswer) && afterTheirAnswer[index]!.some((row, at) => !same(row.from, perCall[index]![at]!.from));
      return changed ? { status: 409, body: { error: CHANGED_WHILE_ASKING } } : undefined;
    };
    const by = asked === "allow" ? allowedByPerson(auth) : auth;
    const outcomes = new Map<PreparedCall, SettingChange[]>(), made: PreparedCall[] = [], notes: string[] = [];
    let refused: { status: number; error: string } | undefined;
    const inOrder = finishingAfterTheirAnswerLast(calls.map((call, index) => ({ call, rows: perCall[index]!, refusal: leftAlone(index) })), ({ rows }) => rows[0]!);
    for (const { call, rows: own, refusal } of inOrder) {
      const answer = refusal ?? await run(by, call);
      if (went(answer)) made.push(call);
      if (went(answer) && call.action.done) notes.push(call.action.done);
      if (went(answer)) logDone(ctx, call, changeInWords(call), asked);
      else refused ??= { status: answer.status, error: `${call.title}: ${errorOf(answer)}` };
      outcomes.set(call, own.map((row) => (went(answer) ? row : { ...row, failure: errorOf(answer) })));
    }
    const change: SettingsChange = { rows: groupedByPlace(await deps.settings.rowsAsSavedNow(calls.flatMap((call) => outcomes.get(call)!), auth)), ...extra, applied: true };
    if (asked !== undefined || change.rows.some((row) => !row.failure)) deps.showChangedSettings(ctx.bot, ctx.threadId, requestId, change);
    if (refused && change.rows.every((row) => row.failure)) return ctx.json(ctx.res, refused.status, { error: refused.error });
    const { title, subtitle } = settingsInWords(change, undefined);
    return ctx.json(ctx.res, 200, { text: [`${title}:\n${subtitle}`, ...notes, "The person sees this on a card in the chat, so don't list it again."].join("\n") });
  }

  return {
    async internal(ctx: TakoActionsContext): Promise<typeof PASS | void> {
      if (ctx.path !== TAKO_ACTION_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      const parsed = bodySchema.safeParse(await ctx.readBody());
      if (!parsed.success) return ctx.json(ctx.res, 400, { error: "tako_action takes search (words), or action (an id from search) with input and optionally device, or changes (a list of those) for several settings at once." });
      const body = parsed.data;
      const reader = readerOf(ctx);
      if ("search" in body) {
        const found = [...searchActions(body.search, reader.language).map(({ action, choices }) => describeAction(action, reader, choices, ctx.mode)), ...findPlaces(body.search, reader)];
        return ctx.json(ctx.res, 200, { text: found.length ? found.join("\n") : `Nothing matches "${body.search}". Try other words, or search "places" for every place in the app.` });
      }
      const owner = deps.actingAs(), auth: RequestAuth = owner.kind === "loopback" ? { ...owner, askedInThread: ctx.threadId } : owner;
      const calls: PreparedCall[] = [];
      for (const call of "changes" in body ? body.changes : [body]) {
        const prepared = await prepare(ctx, call, auth);
        if ("error" in prepared) return ctx.json(ctx.res, prepared.status, { error: prepared.error });
        calls.push(prepared);
      }
      const rows = await deps.settings.rowsOf(calls, auth);
      if (Array.isArray(rows)) return changeSettings(ctx, calls, rows, auth);
      if ("unread" in rows) return ctx.json(ctx.res, rows.unread.status, { error: `${calls[0]!.title}: ${rows.unread.error} Nothing was changed.` });
      if (calls.length > 1) return ctx.json(ctx.res, 400, { error: `${rows.notASetting.action.id} is not a setting, so it can't share a card: call it on its own. Nothing was changed.` });
      return runOne(ctx, calls[0]!, auth);
    },

    async runHeld(auth: RequestAuth, by: Pick<TakoActionsContext, "bot" | "threadId">, waited: HeldAction): Promise<{ state: "done" } | { state: "failed"; error: string }> {
      const call = await prepare({ ...by, withStoredAvatar: async (_auth, input) => input }, { action: waited.action, input: waited.input, device: waited.device }, auth);
      if ("error" in call) return { state: "failed", error: call.error };
      if (staysBehindText(call.staysBehind) !== waited.staysBehind) return { state: "failed", error: CHANGED_WHILE_ASKING };
      const answer = await (waited.settingsWere ? runHeldSetting(auth, by.threadId, call, waited.settingsWere) : run(auth, call));
      if (!went(answer)) return { state: "failed", error: errorOf(answer) };
      logDone(by, call, waited.text, "allow");
      return { state: "done" };
    },
  };
}
