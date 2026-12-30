import { z } from "zod";

import { TURN_MODES, type TurnMode } from "../../../packages/shared/permissions.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { cancelledChatFollowup } from "../message-db.ts";
import { newSinceLastHandOver, passedOnLead, passedOnSchema } from "../passed-on.ts";
import { reachRefusal } from "../peer-roster.ts";
import { withMessageNote, withNewsNote, workOriginSchema, type WorkOrigin } from "../peer-provenance.ts";
import { jobFilesSchema } from "../runtime/store.ts";
import { cancelSteeredMessage, isSteeredMessageQueued, queuedAnswers, queueSteeredMessage, waitingBotMessages } from "../steer-queue.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { handedAt, turnOf } from "./handed-on.ts";
import { withNote, type JobFiles } from "./job-files.ts";

const placeOfMessageSchema = z.object({ id: z.string(), threadId: z.string() });

export const botMessageSchema = z.object({
  id: z.string().min(1), toBotId: z.string().min(1), text: z.string().min(1), act: z.boolean(), files: jobFilesSchema.optional(),
  from: z.object({ botId: z.string().min(1), name: z.string(), threadId: z.string().min(1), answerIn: z.string().min(1), peers: z.array(z.string()).optional() }),
  origin: workOriginSchema, level: z.enum(TURN_MODES), unattended: z.boolean(), outside: z.boolean(), passedOn: passedOnSchema,
  read: z.array(placeOfMessageSchema), answers: z.array(placeOfMessageSchema), wroteTo: z.string().optional(),
});
export type BotMessage = z.output<typeof botMessageSchema>;

export const placeSchema = z.object({ id: z.string().min(1), toBotId: z.string().min(1), toThreadId: z.string() });
export type MessagePlace = z.output<typeof placeSchema>;

export const STANDINGS = ["waiting", "working", "ended", "stopped", "unknown"] as const;
export type Standing = (typeof STANDINGS)[number];

export interface OpenAsk { threadId: string; answerIn: string; outside?: true }

export interface ArrivalDeps {
  deviceName: string;
  store: Pick<Store, "ownBot" | "tasks" | "taskByThread" | "activePath" | "messagesFor" | "appendMessage" | "createTask">;
  files: Pick<JobFiles, "bringAll" | "copyToBot" | "shown">;
  mainThread(botId: string): string | undefined;
  outside(threadId: string): boolean;
  markOutside(threadId: string): void;
  mayJoinTurn(botId: string, threadId: string, message: { origin: WorkOrigin; level?: TurnMode; unattended: boolean }): boolean;
  joinTurn(threadId: string, prompt: string, unread: () => void): Promise<((row: Message) => void) | undefined>;
  contextGrew(bot: BotRecord, threadId: string): void;
  startWaitingTurns(): void;
  atWork(botId: string, threadId: string): boolean;
  helpersAtWork(botId: string, threadId: string): boolean;
  stop(botId: string, threadId: string): Promise<void>;
  openAsk(botId: string, id: string): OpenAsk | undefined;
  answered(id: string): void;
  passedOnGoesOn(threadId: string, request: string, seen: readonly string[]): Promise<boolean>;
}

const isFromPerson = (row: Message): boolean => row.role === "user" && row.kind === "text" && !row.peerAsk;

export function createBotMessageArrival(deps: ArrivalDeps) {
  const { store } = deps;
  const arriving = new Map<string, Promise<{ threadId: string; state: "waiting" | "working" }>>();
  const waitingAs = (id: string) => waitingBotMessages().find(({ sendId }) => sendId === id);
  const rowOf = (threadId: string, id: string) => store.messagesFor(threadId).find(({ sendId }) => sendId === id);
  const mainChat = (bot: BotRecord): string => deps.mainThread(bot.id) ?? bot.threadId;

  function news(botId: string, threadId: string, text: string, from: string, sendId?: string): void {
    const to = store.ownBot(botId);
    if (!to) return;
    store.appendMessage(threadId, { role: "bot", kind: "activity", forModel: true, text: withNewsNote(text, from), ...(sendId ? { sendId } : {}) });
    deps.contextGrew(to, threadId);
  }

  function chatAlready({ id, read, answers, from }: BotMessage, to: BotRecord): string | undefined {
    const mayHoldIt = [mainChat(to), ...[...read, ...answers].map(({ threadId }) => threadId), ...store.tasks(to.id).filter(({ openedBy }) => openedBy?.botId === from.botId).map(({ threadId }) => threadId)];
    return waitingAs(id)?.threadId ?? mayHoldIt.find((threadId) => store.taskByThread(to.id, threadId) && rowOf(threadId, id));
  }

  function chatFor({ outside, answers, read, wroteTo, from }: BotMessage, to: BotRecord): string {
    const asks = read.flatMap(({ id }) => deps.openAsk(to.id, id) ?? []);
    const isOpen = (threadId: string): boolean => { const chat = store.taskByThread(to.id, threadId); return chat ? chat.archivedAt === undefined : false; };
    const mayReceive = (threadId: string | undefined): threadId is string => threadId !== undefined && isOpen(threadId) && (!outside || deps.outside(threadId) || asks.some((ask) => ask.outside && ask.answerIn === threadId));
    const asked = [...(outside ? [wroteTo] : []), ...asks.map(({ answerIn }) => answerIn), ...answers.map(({ threadId }) => threadId)].findLast(mayReceive);
    if (asked) return asked;
    if (!outside) return mainChat(to);
    const chat = store.createTask(to.id, `@${from.name}`, false, { botId: from.botId, name: from.name, at: Date.now() }, undefined, undefined, false, true)!;
    deps.markOutside(chat.threadId);
    return chat.threadId;
  }

  function askLines({ read, answers }: BotMessage, to: BotRecord): { rows: Message[]; line: Message; threadId: string; ofThisTurn: boolean }[] {
    const places = [...read.flatMap(({ id }) => { const ask = deps.openAsk(to.id, id); return ask ? [{ id, threadId: ask.threadId, ofThisTurn: false }] : []; }), ...answers.map((one) => ({ ...one, ofThisTurn: true }))];
    return places.flatMap(({ id, threadId, ofThisTurn }) => {
      const rows = store.taskByThread(to.id, threadId) ? store.messagesFor(threadId) : [], line = rows.find(({ toBot }) => toBot?.id === id);
      return line ? [{ rows, line, threadId, ofThisTurn }] : [];
    });
  }

  async function deliver(message: BotMessage, to: BotRecord, asked: ReturnType<typeof askLines>[number] | undefined): Promise<{ threadId: string; state: "waiting" | "working" }> {
    const { id, from, origin, unattended, files } = message;
    const threadId = chatFor(message, to), continues = asked && handedAt(asked.rows, asked.line), level = continues ? continues.level : message.level;
    const peerAsk = { botId: from.botId, name: from.name, threadId: from.answerIn, ...(level ? { level } : {}), ...(continues?.request ? { request: continues.request } : {}), ...(unattended ? { unattended } : {}) };
    const passedOn = newSinceLastHandOver(store.activePath(threadId), message.passedOn);
    const prompt = withMessageNote(withNote(message.text, deps.files.copyToBot(to.id, from.name, files)), { from: from.name, origin }), text = deps.files.shown(message.text, files);
    const queue = (rowId?: string) => queueSteeredMessage(to.id, threadId, text, { prompt, sendId: id, peerAsk, passedOn, origin, unattended, rowId }).id;
    const isStopped = () => asked !== undefined && store.messagesFor(asked.threadId).find((one) => one.id === asked.line.id)?.toBot?.state === "stopped";
    let row: Message | undefined;
    const joined = deps.mayJoinTurn(to.id, threadId, { origin, level, unattended }) ? await deps.joinTurn(threadId, passedOnLead(passedOn, prompt) + prompt, () => { if (!isStopped()) queue(row?.id); }).catch(() => undefined) : undefined;
    if (joined) {
      row = store.appendMessage(threadId, { role: "user", kind: "text", text, sendId: id, peerAsk, passedOn, steered: true });
      joined(row);
      return { threadId, state: "working" };
    }
    if (isStopped()) {
      news(to.id, threadId, text, from.name, id);
      return { threadId, state: "working" };
    }
    const queueId = queue();
    deps.startWaitingTurns();
    return { threadId, state: isSteeredMessageQueued(to.id, threadId, queueId) ? "waiting" : "working" };
  }

  async function take(message: BotMessage, deviceId: string | undefined): Promise<{ threadId: string; state: "waiting" | "working" }> {
    const to = store.ownBot(message.toBotId);
    if (!to || to.hidden) throw new DeviceLinkError(404, `That bot is no longer on ${deps.deviceName}.`);
    const { id, from, read, act, text, files } = message;
    const refused = reachRefusal({ id: from.botId, name: from.name, peers: from.peers }, to);
    if (refused) throw new DeviceLinkError(403, refused);
    const already = chatAlready(message, to);
    if (already) return { threadId: already, state: waitingAs(id) ? "waiting" : "working" };
    if (deviceId) await deps.files.bringAll(deviceId, files);
    const asks = askLines(message, to), ofThisTurn = asks.filter((one) => one.ofThisTurn);
    const wakesNobody = !act || (ofThisTurn.length > 0 && ofThisTurn.every(({ line }) => line.toBot!.state === "stopped"));
    let arrived: { threadId: string; state: "waiting" | "working" };
    if (wakesNobody) {
      news(to.id, mainChat(to), withNote(text, deps.files.copyToBot(to.id, from.name, files)), from.name, id);
      arrived = { threadId: mainChat(to), state: "working" };
    } else arrived = await deliver(message, to, asks.at(-1));
    if (act) for (const { id: asked } of read) if (deps.openAsk(to.id, asked)) deps.answered(asked);
    return arrived;
  }

  return {
    receive(message: BotMessage, deviceId?: string): Promise<{ threadId: string; state: "waiting" | "working" }> {
      const taking = arriving.get(message.id) ?? take(message, deviceId).finally(() => arriving.delete(message.id));
      arriving.set(message.id, taking);
      return taking;
    },

    async stands({ id, toBotId, toThreadId }: MessagePlace, seen: readonly string[]): Promise<Standing> {
      if (waitingAs(id)) return "waiting";
      if (!store.taskByThread(toBotId, toThreadId)) return "unknown";
      const rows = store.messagesFor(toThreadId), row = rowOf(toThreadId, id);
      if (!row) return cancelledChatFollowup("bot", toBotId, toThreadId, id) ? "stopped" : "unknown";
      if (turnOf(rows, row)?.start.requestCancelled) return "stopped";
      const { request } = handedAt(rows, row);
      if (request && await deps.passedOnGoesOn(toThreadId, request, seen)) return "working";
      const now = handedAt(store.messagesFor(toThreadId)).request;
      return deps.helpersAtWork(toBotId, toThreadId) || (now === request && deps.atWork(toBotId, toThreadId)) ? "working" : "ended";
    },

    leaveAnswersUnread(threadId: string, isStopped: (answer: { request?: string }) => boolean): void {
      for (const { queueId, botId, text, from } of queuedAnswers(threadId)) if (isStopped(from) && cancelSteeredMessage(botId, queueId, threadId)) news(botId, threadId, text, from.name);
    },

    takeBack(id: string): boolean {
      const waiting = waitingAs(id);
      return waiting !== undefined && cancelSteeredMessage(waiting.botId, waiting.queueId, waiting.threadId);
    },

    async stop({ id, toBotId, toThreadId }: MessagePlace): Promise<void> {
      const to = store.ownBot(toBotId), rows = to && store.taskByThread(toBotId, toThreadId) ? store.messagesFor(toThreadId) : [], row = rows.find((one) => one.sendId === id && one.role === "user");
      const { request } = row ? handedAt(rows, row) : {};
      if (!to || !row || handedAt(rows).request !== request) return;
      const isShared = rows.some((one) => (isFromPerson(one) || (one.role === "user" && one.peerAsk?.threadId !== undefined && one.peerAsk.request === undefined && one.peerAsk.botId !== row.peerAsk!.botId)) && handedAt(rows, one).request === request);
      if (!isShared) return deps.stop(toBotId, toThreadId);
      if (!deps.atWork(toBotId, toThreadId)) return;
      const name = row.peerAsk!.name, text = `${name} no longer needs what it asked you here: "${row.text}". Leave that part and go on with the rest.`;
      const joined = await deps.joinTurn(toThreadId, withNewsNote(text, name), () => deps.contextGrew(to, toThreadId)).catch(() => undefined);
      const told = store.appendMessage(toThreadId, { role: "bot", kind: "activity", forModel: true, text: withNewsNote(text, name) });
      if (joined) joined(told);
      else deps.contextGrew(to, toThreadId);
    },
  };
}
