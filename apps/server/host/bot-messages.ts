import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { z } from "zod";

import type { SentMessageState } from "../../../packages/shared/bot-work.ts";
import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { redactSecretsInText } from "../../../packages/shared/redact.ts";
import type { BotAttachment } from "../bot-attachment.ts";
import { NO_SUCH_ROUTE, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { savedById } from "../device-move/saved-by-id.ts";
import { passOnToFollowUp, type PersonWords } from "../passed-on.ts";
import type { WorkOrigin } from "../peer-provenance.ts";
import { AUTHORITY, fromNote } from "../provenance-label.ts";
import type { ServerLineKey } from "../server-line-keys.ts";
import { serverLine } from "../server-lines.ts";
import { onSteeredQueueChange, queueSteeredMessage, waitingBotMessages } from "../steer-queue.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { botMessageSchema, createBotMessageArrival, placeSchema, STANDINGS, type ArrivalDeps, type BotMessage, type Standing } from "./bot-message-arrival.ts";
import { handedAt, turnOf } from "./handed-on.ts";
import { jobFile, RECEIVER_FETCHES_FILES_TIMEOUT_MS } from "./job-files.ts";

export interface WritingTurn {
  bot: BotRecord;
  threadId: string;
  origin: WorkOrigin;
  outside: boolean;
  level: TurnMode;
  unattended: boolean;
  personWords: PersonWords;
  attach(path: string): Promise<BotAttachment>;
  assertActive(): void;
}

export interface MessageToBot {
  bot: string;
  message: string;
  act: boolean;
  files: string[];
}

export interface AskedBot { botId: string; name: string; threadId: string }

export type Written = { refused: string } | { state: "delivered" | "waiting"; note: string };

const underWaySchema = z.object({
  botId: z.string(), threadId: z.string(), answerIn: z.string(), request: z.string().optional(), outside: z.literal(true).optional(),
  toBotId: z.string(), toName: z.string(), toThreadId: z.string(),
  unread: botMessageSchema.optional(), isTakenBack: z.literal(true).optional(),
});
type UnderWay = z.infer<typeof underWaySchema>;
export const sentMessagesSchema = z.array(z.tuple([z.string(), underWaySchema]));

export const savedUnderWay = (dataDir: string) => savedById(join(dataDir, "bot-messages-under-way.json"), underWaySchema);

const NOT_DELIVERED = {
  gone: "server.bots.notDelivered.gone", notAllowed: "server.bots.notDelivered.notAllowed", failed: "server.bots.notDelivered.failed",
} as const satisfies Record<string, ServerLineKey>;

export type WhereABotIs = { here: true } | { device: string; deviceName: string; online: boolean } | "not known yet" | "nowhere";

const messageRoute = linkRoute("bot-message", botMessageSchema, z.object({ threadId: z.string(), state: z.enum(["waiting", "working"]) }));
const standsRoute = linkRoute("bot-message-stands", placeSchema.extend({ seen: z.array(z.string()) }), z.object({ state: z.enum(STANDINGS) }));
const takeBackRoute = linkRoute("bot-message-take-back", placeSchema, z.object({ isTakenBack: z.boolean() }));
const stopRoute = linkRoute("bot-message-stop", placeSchema, z.object({}));

export interface BotMessagesDeps extends Omit<ArrivalDeps, "openAsk" | "answered" | "passedOnGoesOn" | "store" | "deviceName"> {
  dataDir: string;
  store: ArrivalDeps["store"] & Pick<Store, "bot" | "patchMessage">;
  link: Pick<DeviceLink, "name" | "call" | "handle">;
  resolver(from: BotRecord): Promise<(named: string) => { id: string } | { error: string }>;
  whereIs(botId: string): WhereABotIs;
  nameOf(botId: string): string;
  refusal(botId: string, from: { botId: string; threadId: string }): string | undefined;
  language(threadId: string): string | undefined;
  worksForAnother(threadId: string): boolean;
  wrote(id: string, threadId: string): void;
  endedUnanswered(botId: string, threadId: string): void;
  answerIn(botId: string, threadId: string): string;
}

const HELPERS_REPORT = "Only the bot itself writes to other bots. Put what it should ask or tell them in your result.";
const OUTSIDE_LEAVES_NO_NEWS = "This work came in from outside, so it can't leave news in another bot's chat. Write with act true if that bot has to do something.";
const MESSAGES_LOOKED_BACK = 50;
const LOOK_AGAIN_MS = 1_000;
const TIMEOUT_MS = 5_000;

const isFinal = ({ status, message }: DeviceLinkError): boolean => status < 500 && message !== NO_SUCH_ROUTE;

export function createBotMessages(deps: BotMessagesDeps) {
  const { store, link } = deps;
  const { entries: underWay, save } = savedUnderWay(deps.dataDir);
  const looking = new Map<string, { again: boolean }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isReady = false;

  const awayAt = (botId: string) => { const place = deps.whereIs(botId); return typeof place === "object" && "device" in place ? place : undefined; };
  const placeOf = (id: string, { toBotId, toThreadId }: UnderWay) => ({ id, toBotId, toThreadId });

  const arrival = createBotMessageArrival({
    ...deps, deviceName: link.name,
    openAsk: (botId, id) => { const one = underWay.get(id); return one?.botId === botId && !one.isTakenBack ? one : undefined; },
    answered: (id) => settle(id, "answered"),
    passedOnGoesOn: async (threadId, request, seen) => {
      const onward = [...underWay].filter(([id, one]) => one.threadId === threadId && one.request === request && !one.isTakenBack && !seen.includes(id));
      return (await Promise.all(onward.map(([id, one]) => stands(id, one, [...seen, id]).catch(() => "working")))).some((state) => state !== "ended" && state !== "stopped");
    },
  });

  async function stands(id: string, one: UnderWay, seen: readonly string[]): Promise<Standing> {
    if (!one.toThreadId) return "unknown";
    const place = deps.whereIs(one.toBotId);
    if (place === "nowhere") return "ended";
    if (place === "not known yet") return "working";
    if ("here" in place) return arrival.stands(placeOf(id, one), seen);
    return place.online ? (await link.call(place.device, standsRoute, { ...placeOf(id, one), seen: [...seen] }, { timeoutMs: TIMEOUT_MS })).state : "working";
  }

  function show(id: string, { threadId, toThreadId }: UnderWay, state: SentMessageState, why?: string): void {
    const line = store.messagesFor(threadId).find(({ toBot }) => toBot?.id === id), shown = line?.toBot;
    if (!shown || (shown.state === state && (shown.threadId ?? "") === toThreadId)) return;
    store.patchMessage(threadId, line.id, { toBot: { ...shown, state, ...(toThreadId ? { threadId: toThreadId } : {}), ...(why ? { why } : {}) } });
  }

  function settle(id: string, state: Exclude<SentMessageState, "waiting" | "working">, why?: string): void {
    const one = underWay.get(id);
    if (!one) return;
    show(id, one, state, why);
    underWay.delete(id);
    save();
    if (state === "ended") deps.endedUnanswered(one.botId, one.threadId);
  }

  function settleNotDelivered(id: string, one: UnderWay, status?: number): void {
    const isGone = status === 404 || deps.whereIs(one.toBotId) === "nowhere" || store.bot(one.toBotId)?.hidden;
    const why = isGone ? NOT_DELIVERED.gone : status === undefined || status === 403 ? NOT_DELIVERED.notAllowed : NOT_DELIVERED.failed;
    settle(id, "not-delivered", serverLine(deps.language(one.threadId), why, { from: deps.nameOf(one.botId), name: one.toName }));
  }

  function tellNotDelivered(id: string, one: UnderWay, message: BotMessage, why: string, status?: number): void {
    settleNotDelivered(id, one, status);
    const sender = store.bot(one.botId), text = `Your message to ${one.toName} was not delivered. ${why}`, prompt = `${fromNote("Tako", "notice", AUTHORITY.info)}\n${text}`;
    if (!sender || !store.taskByThread(sender.id, one.threadId)) return;
    if (!message.act) {
      store.appendMessage(one.threadId, { role: "bot", kind: "activity", forModel: true, text: prompt });
      return deps.contextGrew(sender, one.threadId);
    }
    const { level, unattended } = message, { request } = one;
    queueSteeredMessage(sender.id, one.threadId, text, {
      prompt, forModel: true, origin: { kind: "outside" }, unattended, peerAsk: { botId: sender.id, name: sender.name, level, ...(request ? { request } : {}), ...(unattended ? { unattended } : {}) },
    });
  }

  async function send(id: string, one: UnderWay, message: BotMessage): Promise<void> {
    const away = awayAt(one.toBotId);
    const { threadId, state } = away ? await link.call(away.device, messageRoute, message, { timeoutMs: message.files?.length ? RECEIVER_FETCHES_FILES_TIMEOUT_MS : TIMEOUT_MS }) : await arrival.receive(message);
    if (!underWay.has(id)) return;
    one.toThreadId = threadId;
    if (!one.isTakenBack) show(id, one, state);
    if (!message.act) underWay.delete(id);
    save();
  }

  async function takeBackRefused(id: string, one: UnderWay, message: BotMessage): Promise<boolean> {
    const why = deps.refusal(one.toBotId, { botId: one.botId, threadId: one.threadId }), away = awayAt(one.toBotId);
    if (!why) return false;
    const isTakenBack = !one.toThreadId || deps.whereIs(one.toBotId) === "nowhere" || (away ? (await link.call(away.device, takeBackRoute, placeOf(id, one), { timeoutMs: TIMEOUT_MS })).isTakenBack : arrival.takeBack(id));
    if (!isTakenBack || !underWay.has(id)) return false;
    tellNotDelivered(id, one, message, why);
    deps.startWaitingTurns();
    return true;
  }

  async function lookAfter(id: string, one: UnderWay): Promise<void> {
    const sender = store.bot(one.botId), place = deps.whereIs(one.toBotId), away = awayAt(one.toBotId);
    if (!one.isTakenBack && (!sender || sender.movedTo?.state === "moved" || !store.taskByThread(one.botId, one.threadId))) return settle(id, "ended");
    if (place === "not known yet" || (away && !away.online)) return;
    if (one.isTakenBack) {
      if (away) await link.call(away.device, stopRoute, placeOf(id, one), { timeoutMs: TIMEOUT_MS });
      else if (!arrival.takeBack(id)) await arrival.stop(placeOf(id, one));
      return settle(id, "stopped");
    }
    if (one.unread && await takeBackRefused(id, one, one.unread)) return;
    if (!one.toThreadId) return send(id, one, one.unread!);
    const state = await stands(id, one, [id]);
    if (underWay.get(id) !== one || one.isTakenBack) return;
    if (state === "waiting") return show(id, one, state);
    if (state === "unknown" && one.unread) {
      one.toThreadId = "";
      return send(id, one, one.unread);
    }
    if (state !== "working") return settle(id, state === "stopped" ? "stopped" : "ended");
    show(id, one, state);
    if (!one.unread) return;
    delete one.unread;
    save();
  }

  async function look(id: string): Promise<void> {
    const now = looking.get(id), one = underWay.get(id);
    if (now) now.again = true;
    if (now || !one) return;
    const mine = { again: false };
    looking.set(id, mine);
    try {
      await lookAfter(id, one);
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (isFinal(error) && underWay.has(id)) {
        if (one.isTakenBack) settle(id, "stopped");
        else if (one.unread) {
          tellNotDelivered(id, one, one.unread, error.message, error.status);
          deps.startWaitingTurns();
        } else settle(id, "ended");
      }
    } finally {
      looking.delete(id);
    }
    if (mine.again) await look(id);
  }

  function lookAfterAll(): void {
    if (!isReady) return;
    clearTimeout(timer);
    for (const id of underWay.keys()) void look(id).catch((error) => console.error("bot-messages:", error));
    if (underWay.size) (timer = setTimeout(lookAfterAll, LOOK_AGAIN_MS)).unref();
  }
  onSteeredQueueChange(() => queueMicrotask(lookAfterAll));

  const whenReady = <In, Out>(answer: (input: In, caller: { id: string }) => Promise<Out>) => async (input: In, caller: { id: string }) => {
    if (!isReady) throw new DeviceLinkError(503, `${link.name} is still starting.`);
    return answer(input, caller);
  };
  link.handle(messageRoute, whenReady((message, caller) => arrival.receive(message, caller.id)));
  link.handle(standsRoute, whenReady(async ({ seen, ...place }) => ({ state: await arrival.stands(place, seen) })));
  link.handle(takeBackRoute, whenReady(async ({ id }) => ({ isTakenBack: arrival.takeBack(id) })));
  link.handle(stopRoute, whenReady(async (place) => {
    if (!arrival.takeBack(place.id)) await arrival.stop(place);
    return {};
  }));

  async function messageFrom(from: WritingTurn, to: { id: string }, { message, act, files }: MessageToBot): Promise<BotMessage> {
    const { bot, threadId, origin, outside, level, unattended } = from, rows = store.activePath(threadId), waiting = new Set(waitingBotMessages().map(({ sendId }) => sendId));
    const fromIt = (row: Message) => (row.peerAsk?.botId === to.id && row.peerAsk.threadId && row.sendId && !waiting.has(row.sendId) ? [{ id: row.sendId, threadId: row.peerAsk.threadId }] : []);
    const attached = await Promise.all(files.map((path) => from.attach(path))), last = rows.at(-1), begun = rows.find(({ id }) => id === handedAt(rows).request), wroteTo = rows.findLast(({ toBot }) => toBot?.to.botId === to.id)?.toBot?.threadId;
    const ofThisWork = new Set([begun, last].flatMap((row) => (row && turnOf(rows, row)?.rows) ?? []));
    return {
      id: randomUUID(), toBotId: to.id, text: message, act, ...(attached.length ? { files: attached.map(jobFile) } : {}),
      from: { botId: bot.id, name: bot.name, threadId, answerIn: deps.answerIn(bot.id, threadId), ...(bot.peers ? { peers: bot.peers } : {}) },
      origin: origin.kind === "user" ? { kind: "user", request: origin.request } : origin, level, unattended, outside, passedOn: from.personWords(passOnToFollowUp),
      read: rows.flatMap(fromIt).slice(-MESSAGES_LOOKED_BACK), answers: rows.filter((row) => ofThisWork.has(row)).flatMap(fromIt), ...(wroteTo ? { wroteTo } : {}),
    };
  }

  async function write(from: WritingTurn, call: MessageToBot): Promise<Written> {
    const { bot, threadId } = from;
    if (deps.worksForAnother(threadId)) return { refused: HELPERS_REPORT };
    const found = (await deps.resolver(bot))(call.bot);
    if ("error" in found) return { refused: found.error };
    if (found.id === bot.id) return { refused: "Choose another bot, not yourself." };
    const refused = deps.refusal(found.id, { botId: bot.id, threadId });
    if (refused) return { refused };
    if (!call.act && from.outside) return { refused: OUTSIDE_LEAVES_NO_NEWS };
    const toName = deps.nameOf(found.id), { request } = handedAt(store.activePath(threadId));
    const message = await messageFrom(from, found, call), { id } = message;
    from.assertActive();
    deps.wrote(id, threadId);
    if (call.act) store.appendMessage(threadId, { role: "bot", kind: "activity", toBot: { id, to: { botId: found.id, name: toName }, text: redactSecretsInText(call.message), state: "waiting" } });
    underWay.set(id, { botId: bot.id, threadId, answerIn: message.from.answerIn, ...(request ? { request } : {}), ...(from.outside ? { outside: true as const } : {}), toBotId: found.id, toName, toThreadId: "", unread: message });
    save();
    return await sendNow(id, message) ?? answerFor(id, toName, call.act);
  }

  async function sendNow(id: string, message: BotMessage): Promise<Written | undefined> {
    const away = awayAt(message.toBotId), one = underWay.get(id)!;
    if (away && !away.online) return undefined;
    looking.set(id, { again: false });
    try {
      await send(id, one, message);
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      if (isFinal(error)) {
        settleNotDelivered(id, one, error.status);
        return { refused: error.message };
      }
    } finally {
      looking.delete(id);
      lookAfterAll();
    }
    return undefined;
  }

  function answerFor(id: string, name: string, act: boolean): Written {
    const one = underWay.get(id), away = awayAt(one?.toBotId ?? "");
    if (one && !one.toThreadId) return { state: "waiting", note: `${away?.deviceName ?? "Its computer"} can't take it now: it is off, or its Tako is older. Your message goes out by itself as soon as it can.${act ? ` ${name}'s answer comes here by itself.` : ""}` };
    if (!act) return { state: "delivered", note: `${name} reads it the next time it works. Nothing comes back.` };
    const line = store.messagesFor(one?.threadId ?? "").find(({ toBot }) => toBot?.id === id);
    return line?.toBot?.state === "waiting"
      ? { state: "waiting", note: `${name} is busy and hasn't read it yet: it gets your message after what it is on. Its answer comes here by itself.` }
      : { state: "delivered", note: `${name} has it. Its answer comes here by itself.` };
  }

  async function stopAskedIn(threadId: string, onlyFor?: string): Promise<string[]> {
    const isStopped = ({ request }: { request?: string }) => onlyFor === undefined || request === onlyFor;
    arrival.leaveAnswersUnread(threadId, isStopped);
    const asked = [...underWay].filter(([, one]) => one.threadId === threadId && isStopped(one) && !one.isTakenBack);
    for (const [id, one] of asked) {
      one.isTakenBack = true;
      show(id, one, "stopped");
    }
    if (asked.length) save();
    await Promise.all(asked.map(([id]) => look(id)));
    return asked.map(([, { toName }]) => toName);
  }

  return {
    write,

    settleFinished(): void {
      isReady = true;
      lookAfterAll();
    },

    withdrawRefused(): void {
      for (const [id, one] of underWay) {
        const why = one.unread && deps.refusal(one.toBotId, { botId: one.botId, threadId: one.threadId });
        if (why && arrival.takeBack(id)) tellNotDelivered(id, one, one.unread!, why);
      }
    },

    async stopAskedFrom(botId: string, threadId: string): Promise<void> {
      const isAtWork = deps.atWork(botId, threadId), { request } = handedAt(store.activePath(threadId));
      await stopAskedIn(threadId, isAtWork ? request : undefined);
    },

    stopAllAskedFrom: (threadId: string): Promise<string[]> => stopAskedIn(threadId),

    askedFrom: (threadId: string): AskedBot[] => [...underWay.values()].filter((one) => one.threadId === threadId && !one.isTakenBack && one.unread?.act !== false)
      .map(({ toBotId, toName, toThreadId }) => ({ botId: toBotId, name: toName, threadId: toThreadId })),

    sentBy: (botId: string): z.infer<typeof sentMessagesSchema> => [...underWay].filter(([, one]) => one.botId === botId),

    takeIn(sent: z.infer<typeof sentMessagesSchema>): void {
      for (const [id, one] of sent) underWay.set(id, one);
      if (sent.length) save();
      lookAfterAll();
    },
  };
}

export type BotMessages = ReturnType<typeof createBotMessages>;
