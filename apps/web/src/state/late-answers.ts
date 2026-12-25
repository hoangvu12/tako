import type { Action, AppState, Bot } from "./store";

const ASKED_AT = Symbol("bot frames received when this was asked for");
type Answered = { id: string; [ASKED_AT]?: number };

let framesReceived = 0;
export const botFramesReceived = () => framesReceived;
export const countBotFrame = () => ++framesReceived;

/** Marks every bot an HTTP answer carries with how many bot frames the page had received when it asked. */
export function markAsked<T>(answer: T, askedAt: number): T {
  const { bot, bots } = (answer ?? {}) as { bot?: unknown; bots?: unknown };
  for (const one of Array.isArray(bots) ? [bot, ...bots] : [bot]) {
    if (typeof one === "object" && one !== null) (one as Answered)[ASKED_AT] = askedAt;
  }
  return answer;
}

const overtaken = (state: AppState, bot: Answered) => (bot[ASKED_AT] ?? -1) < (state.lastBotFrames?.[bot.id] ?? -1);

function answeredBots(action: Action): Answered[] {
  switch (action.type) {
    case "botPatched":
    case "taskSwitched":
    case "botAdded":
      return [action.bot];
    case "hydrate":
      return action.bots.filter((bot: Answered) => bot[ASKED_AT] !== undefined);
    default:
      return [];
  }
}

const TRANSCRIPT_FIELDS = new Set(["messages", "hasMore", "activeLeafId", "awaitingThreadSnapshot", "transcriptLoaded", "transcriptStale", "switchingTo"]);
const recordOf = (bot: Bot | undefined) => bot && Object.fromEntries(Object.entries(bot).filter(([field]) => !TRANSCRIPT_FIELDS.has(field)));

function sameRecord(before: Bot | undefined, after: Bot | undefined): boolean {
  const was: Record<string, unknown> = recordOf(before) ?? {}, is: Record<string, unknown> = recordOf(after) ?? {};
  return Object.keys({ ...was, ...is }).every((field) => was[field] === is[field] || JSON.stringify(was[field]) === JSON.stringify(is[field]));
}

/** An answer asked for before the bot's last frame may be older or newer than that frame. When it changes what the page
 * holds, the snapshot is read again, so neither has to be guessed right. */
export const rereadsAfterLateAnswers = (reducer: (state: AppState, action: Action) => AppState) => (state: AppState, action: Action): AppState => {
  const next = reducer(state, action);
  if (action.type === "botFrame") return { ...next, lastBotFrames: { ...next.lastBotFrames, [action.bot.id]: action.frame } };
  if (action.type === "deleteBot") return action.frame === undefined ? next : { ...next, lastBotFrames: { ...next.lastBotFrames, [action.botId]: action.frame } };
  const late = answeredBots(action).filter((bot) => overtaken(state, bot));
  const held = (from: AppState, id: string) => from.bots.find((bot) => bot.id === id);
  return late.every(({ id }) => sameRecord(held(state, id), held(next, id))) ? next : { ...next, snapshotRereads: (next.snapshotRereads ?? 0) + 1 };
};
