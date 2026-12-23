import { botShowsUnread } from "@/lib/bot-unread";
import type { Action, AppState, Bot, Group } from "./store";

type Transcript = Pick<Bot, "threadId" | "messages" | "hasMore" | "activeLeafId" | "transcriptLoaded" | "transcriptStale">;
export type SideThread = Transcript & { botId: string };

const transcriptOf = ({ threadId, messages, hasMore, activeLeafId, transcriptLoaded, transcriptStale }: Transcript): Transcript =>
  ({ threadId, messages, hasMore, activeLeafId, transcriptLoaded, transcriptStale });

export function botInSideThread(bot: Bot, side: SideThread): Bot {
  return bot.threadId === side.threadId ? bot
    : { ...bot, ...transcriptOf(side), pinnedMessageId: undefined, switchingTo: undefined, awaitingThreadSnapshot: undefined };
}

export function sideBot(state: Pick<AppState, "bots" | "sideThread">): Bot | undefined {
  const side = state.sideThread;
  const bot = side && state.bots.find((candidate) => candidate.id === side.botId);
  return bot ? botInSideThread(bot, side!) : undefined;
}

export function botInThread(state: Pick<AppState, "bots" | "sideThread">, botId: string, threadId: string | undefined): Bot | undefined {
  const side = sideBot(state);
  return side?.id === botId && side.threadId === threadId ? side : state.bots.find((bot) => bot.id === botId);
}

export function transcriptOwners(state: Pick<AppState, "bots" | "groups" | "sideThread">): Array<Bot | Group> {
  const side = sideBot(state);
  return [...state.bots, ...state.groups, ...(side && !state.bots.includes(side) ? [side] : [])];
}

const LIVE_FRAMES: ReadonlySet<Action["type"]> = new Set(["messageAdded", "messagePatched", "threadActive", "optimisticMessageRemoved"]);
const TRANSCRIPT_ACTIONS: ReadonlySet<Action["type"]> = new Set([
  "transcriptSnapshot", "olderMessages", "send", "editMessage", "switchBranch", "truncateFrom", "answerCard", "answerCardFailed", "dismissCard",
]);

export type OpenChatsAction = Exclude<Action, { type: "openSideThread" | "closeSideThread" | "readThread" }>;
type Reduce = (state: AppState, action: OpenChatsAction) => AppState;

function reduceInSideThread(state: AppState, action: OpenChatsAction, reduce: Reduce): AppState {
  const open = state.bots.find((bot) => bot.id === state.sideThread?.botId)!;
  const seated = sideBot(state)!;
  const next = reduce({ ...state, bots: state.bots.map((bot) => (bot === open ? seated : bot)) }, action);
  const answered = next.bots.find((bot) => bot.id === open.id)!;
  const { pinnedMessageId, switchingTo, awaitingThreadSnapshot } = open;
  return {
    ...next,
    sideThread: { botId: open.id, ...transcriptOf(answered) },
    bots: next.bots.map((bot) => (bot === answered ? { ...answered, ...transcriptOf(open), pinnedMessageId, switchingTo, awaitingThreadSnapshot } : bot)),
  };
}

function followOpenChat(before: AppState, after: AppState, hydrated: boolean): AppState {
  const side = after.sideThread;
  if (!side) return after;
  const left = before.bots.find((bot) => bot.id === side.botId && bot.threadId === side.threadId);
  const still = after.bots.some((bot) => bot.id === side.botId && bot.threadId === side.threadId);
  const held = left && !still ? { botId: side.botId, ...transcriptOf(left) } : side;
  const kept = hydrated && held.transcriptLoaded !== false ? { ...held, transcriptStale: true } : held;
  return kept === side ? after : { ...after, sideThread: kept };
}

function openSideThread(state: AppState, { botId, threadId, cached }: Extract<Action, { type: "openSideThread" }>): AppState {
  if (state.sideThread?.threadId === threadId) return state;
  return { ...state, sideThread: { botId, threadId, messages: cached?.messages ?? [], hasMore: cached?.hasMore, activeLeafId: cached?.activeLeafId, transcriptLoaded: Boolean(cached), transcriptStale: cached ? true : undefined } };
}

function readThread(state: AppState, { botId, threadId }: Extract<Action, { type: "readThread" }>): AppState {
  const read = (bot: Bot): Bot => {
    const tasks = bot.tasks?.map((task) => (task.threadId === threadId ? { ...task, unread: false } : task));
    return { ...bot, tasks, unread: botShowsUnread({ ...bot, tasks }) };
  };
  return { ...state, bots: state.bots.map((bot) => (bot.id === botId ? read(bot) : bot)) };
}

export const aboutSideThread = (state: Pick<AppState, "sideThread">, threadId: string | undefined): string | undefined =>
  state.sideThread?.threadId === threadId ? threadId : undefined;

export const isForChat = (helperThreadId: string | undefined, { threadId, isBeside }: { threadId: string; isBeside: boolean }): boolean =>
  helperThreadId === threadId || (helperThreadId === undefined && !isBeside);

export function reduceWithSideThread(state: AppState, action: Action, reduce: Reduce): AppState {
  if (action.type === "openSideThread") return openSideThread(state, action);
  if (action.type === "closeSideThread") return state.sideThread?.threadId === action.threadId ? { ...state, sideThread: null } : state;
  if (action.type === "readThread") return readThread(state, action);
  const side = state.sideThread;
  const beside = side && "threadId" in action && action.threadId === side.threadId
    && state.bots.some((bot) => bot.id === side.botId && bot.threadId !== side.threadId);
  if (beside && TRANSCRIPT_ACTIONS.has(action.type)) return reduceInSideThread(state, action, reduce);
  const next = followOpenChat(state, reduce(state, action), action.type === "hydrate");
  if (!beside || !LIVE_FRAMES.has(action.type)) return next;
  return { ...reduceInSideThread(next, action, reduce), mascotMotion: next.mascotMotion };
}
