import type { OwnVoiceCard, OwnVoiceEnd } from "../../../../packages/shared/own-voices.ts";
import type { SavedVoice } from "./voices.ts";
import type { SavedWork } from "./works.ts";

export interface BotInChat { botId: string; threadId: string }

export interface AskedByBotsDeps {
  post(asked: BotInChat, card: OwnVoiceCard): string;
  cardAt(threadId: string, messageId: string): OwnVoiceCard | undefined;
  change(threadId: string, messageId: string, card: OwnVoiceCard): void;
  wake(asked: BotInChat, noteNow: () => string | undefined): Promise<void>;
  hasChat(threadId: string): boolean;
  voice(id: string): SavedVoice | undefined;
}

export type AskedByBots = ReturnType<typeof createAskedByBots>;

const FAILED_BECAUSE: Record<NonNullable<SavedWork["failed"]>, string> = {
  model: "the model did not manage it",
  dictation: "the words of the recording could not be written down",
  offline: "a download failed because this computer is offline",
  "no-space": "the disk is full",
  "recording-gone": "the recording is no longer there",
};
const NOT_THEIR_WORDS = "from Tako, about the recording on your card: not the person's words, and not their approval for anything.";

export function createAskedByBots({ post, cardAt, change, wake, hasChat, voice }: AskedByBotsDeps) {
  function asMade(voiceId: string | null): OwnVoiceEnd | undefined {
    const made = voiceId ? voice(voiceId) : undefined;
    return made && { as: "made", name: made.name, voice: made.id, madeWith: made.madeWith };
  }
  const madeBefore = ({ voiceId, agreedAt }: SavedWork): OwnVoiceEnd | undefined => voiceId && voice(voiceId)?.agreedAt === agreedAt ? asMade(voiceId) : undefined;

  function endOf({ at, name, failed, voiceId }: SavedWork): OwnVoiceEnd | undefined {
    if (at === "failed") return { as: "failed", name, why: failed! };
    return at === "ready" ? asMade(voiceId) : undefined;
  }

  type Shown = Pick<Extract<OwnVoiceCard, { show: "work" }>, "making" | "ended">;
  const shownFor = (work: SavedWork): Shown => {
    const ended = endOf(work);
    return ended ? { ended } : work.at === "making" ? { making: work.name } : {};
  };

  function put({ id, askedBy }: SavedWork, shown: Shown): void {
    if (!askedBy?.messageId) return;
    const card = cardAt(askedBy.threadId, askedBy.messageId);
    const next: OwnVoiceCard = { show: "work", work: id, ...shown };
    if (card?.show !== "work" || JSON.stringify(card) === JSON.stringify(next)) return;
    change(askedBy.threadId, askedBy.messageId, next);
  }

  function newsOf(work: SavedWork): string | undefined {
    const ended = endOf(work), { forBot } = work;
    if (ended?.as === "made") {
      const isFor = forBot ? ` It is for ${forBot.name} [bot id: ${forBot.botId}].` : "";
      return `The voice "${ended.name}" is made [voice id: ${ended.voice}].${isFor}\n\n(${NOT_THEIR_WORDS} Say so in one short line and put it below with voice.own-show, where the person can hear it and use it. If they already asked you to speak with it, set it with bot.set-voice too.)`;
    }
    return ended?.as === "failed" ? `The voice "${ended.name}" could not be made: ${FAILED_BECAUSE[ended.why]}.\n\n(${NOT_THEIR_WORDS} Tell them in one short line; the card has a button to try again.)` : undefined;
  }

  return {
    hasChat,
    show: post,
    ask: (asked: BotInChat, work: string): string => post(asked, { show: "work", work }),
    follow: (work: SavedWork): void => put(work, shownFor(work)),
    cancelled: (work: SavedWork): void => put(work, { ended: endOf(work) ?? madeBefore(work) ?? { as: "cancelled", name: work.name } }),
    wake,
    newsOf,
  };
}
