import { cn } from "@/lib/cn";
import { GROK_BOT_FILLS } from "@/lib/user-bubble-tone";
import { failedTurnCause } from "@/lib/failed-turn";
import { isLineOfItsOwn, isStatusActivity } from "@/lib/activity-runs";
import { peerLine, peerRequest } from "@/lib/peer-message";
import { localDay } from "@/lib/transcript-derivations";
import type { TranscriptItem } from "@/lib/activity-runs";
import { type TakoColor } from "@/lib/mascot";
import type { Message } from "@/state/store";
import { isCancelledTranscriptRow } from "../../../../../../packages/shared/client-cancel";
import { isPureLeakedSystemHarnessMessage } from "../../../../../../packages/shared/system-message-guard.ts";

export const SIMPLE_BUBBLE_TEXT = "text-lead leading-5";

const SIMPLE_BUBBLE_SHAPE = `min-w-9 rounded-card px-3 py-[7px] ${SIMPLE_BUBBLE_TEXT}`;

export const SIMPLE_BOT_BUBBLE = `${SIMPLE_BUBBLE_SHAPE} chat-bubble-bot text-ink`;

export const SIMPLE_USER_BUBBLE = `min-w-9 rounded-card px-3 py-[7px] text-lead leading-5 chat-bubble-user bg-bubble-user font-normal`;

export function grokUserBubbleFill(color: TakoColor | undefined): string | undefined {
  return color ? GROK_BOT_FILLS[color]?.bubble : undefined;
}

// oxlint-disable-next-line no-misleading-character-class -- zwj, vs16 and keycap are matched one code point at a time on purpose
const EMOJI_RUN = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\u200d\ufe0f\u20e3\s])+$/u;
const EMOJI_MAX = 3;

export function emojiOnly(text: string | undefined): boolean {
  const bare = text?.replace(/\s/g, "") ?? "";
  if (!bare || !EMOJI_RUN.test(bare) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(bare)) return false;
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(bare)].length <= EMOJI_MAX;
}

export const EMOJI_ONLY_TEXT = "text-ink text-[40px] leading-12";

export const SIMPLE_BUBBLE_MAX = "max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct),calc(100%-82px))] pointer-coarse:max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct),calc(100%-118px))]";

export function plainBotBubble(): string {
  return cn("chat-text w-fit whitespace-pre-wrap", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE);
}

export const SIMPLE_STACKED = "-mt-3";

export interface BubbleJoin {
  above: boolean;
  below: boolean;
}

export function joinedCorners(join: BubbleJoin): string {
  return !join.below ? "rounded-es-square" : "";
}

export function bubbleGroup(message: Message, botId: string): "bot" | "user" | null {
  if (message.kind !== "text" || message.document || message.automation || message.helperFollowup) return null;
  if (message.role === "user") return peerLine(message) ? null : "user";
  if (message.role !== "bot" || peerRequest(message, botId)) return null;
  return isPureLeakedSystemHarnessMessage(message.text) && !message.attachments?.length ? null : "bot";
}

export function isBotTextRow(message: Message, botId: string): boolean {
  return bubbleGroup(message, botId) === "bot";
}

export function quietRow(message: Message, showToolCalls: boolean): boolean {
  if (message.reaction || message.helperFollowup || message.forModel) return true;
  if (message.kind === "digest") return true;
  if (message.kind !== "activity" || isLineOfItsOwn(message)) return false;
  if (message.tool && failedTurnCause(message.tool.name) !== null) return !message.tool.partial || Boolean(message.tool.owned);
  if (showToolCalls) return false;
  if (message.threadRef || isStatusActivity(message)) return false;
  return true;
}

export interface TranscriptSlot {
  group: "bot" | "user" | null;
  hidden: boolean;
  breakBefore: boolean;
  breakAfter: boolean;
  stamped?: boolean;
  sender?: string | null;
  inColumn?: boolean;
}

export function bubbleJoins(slots: readonly TranscriptSlot[]): BubbleJoin[] {
  const shown = slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => !slot.hidden);
  const joins: BubbleJoin[] = slots.map(() => ({ above: false, below: false }));
  for (let at = 1; at < shown.length; at++) {
    const upper = shown[at - 1]!;
    const lower = shown[at]!;
    if (!upper.slot.group || upper.slot.group !== lower.slot.group || upper.slot.breakAfter || lower.slot.breakBefore) continue;
    joins[upper.index]!.below = true;
    joins[lower.index]!.above = true;
  }
  return joins;
}

export type Tuck = "card" | "column";

export function rowTucks(slots: readonly TranscriptSlot[]): (Tuck | undefined)[] {
  const tucks: (Tuck | undefined)[] = slots.map(() => undefined);
  let previous: TranscriptSlot | null = null;
  slots.forEach((slot, index) => {
    if (slot.hidden) return;
    if (previous && !slot.stamped && !previous.breakAfter) {
      if (slot.inColumn && previous.inColumn) tucks[index] = "column";
      else if (slot.sender && slot.sender === previous.sender && !(slot.group && previous.group)) tucks[index] = "card";
    }
    previous = slot;
  });
  return tucks;
}

export const STAMP_GAP_MS = 15 * 60_000;

export function needsStamp(prev: Message | undefined, first: Message): boolean {
  return !prev || localDay(prev.at) !== localDay(first.at) || first.at - prev.at >= STAMP_GAP_MS;
}

export function simpleRowLayout(items: readonly TranscriptItem[], { botId, showToolCalls, drawsNothing, isLine, unreadIds, computerCardUnderId }: {
  botId: string; showToolCalls: boolean; drawsNothing: ReadonlySet<string>; isLine: (message: Message) => boolean; unreadIds: ReadonlySet<string> | null;
  computerCardUnderId?: string;
}): { joins: BubbleJoin[]; tucks: (Tuck | undefined)[]; stampsCompareWith: (Message | undefined)[]; dividerAt: number } {
  const rowsOf = (item: TranscriptItem) => item.kind === "message" ? [item.message] : item.messages;
  const dividerAt = unreadIds ? items.findIndex((item) => rowsOf(item).some((row) => unreadIds.has(row.id))) : -1;
  const stampsCompareWith: (Message | undefined)[] = [];
  let timedFrom: Message | undefined;
  const slotOf = (item: TranscriptItem, i: number): TranscriptSlot => {
    const stamped = timedFrom !== undefined && needsStamp(timedFrom, rowsOf(item)[0]!) || i === dividerAt;
    if (computerCardUnderId && rowsOf(item).some(({ id }) => id === computerCardUnderId)) return { group: null, hidden: false, breakBefore: stamped || i === 0, breakAfter: false, stamped };
    if (item.kind !== "message") return { group: null, hidden: false, breakBefore: stamped || i === 0, breakAfter: false, stamped, inColumn: true };
    const m = item.message;
    const group = isCancelledTranscriptRow(m) ? null : bubbleGroup(m, botId);
    const hidden = drawsNothing.has(m.id) || !group && (quietRow(m, showToolCalls) || (m.role === "bot" && m.kind === "text" && !peerRequest(m, botId) && isPureLeakedSystemHarnessMessage(m.text) && !m.attachments?.length));
    const sender = m.role === "bot" && !peerLine(m) && !peerRequest(m, botId) ? botId : null;
    return { group, hidden, breakBefore: stamped || i === 0 || Boolean(m.automation), breakAfter: Boolean(m.setupOffer), stamped, sender, inColumn: showToolCalls && isLine(m) };
  };
  const slots = items.map((item, i) => {
    stampsCompareWith.push(timedFrom);
    const slot = slotOf(item, i);
    if (!slot.hidden) timedFrom = rowsOf(item).at(-1);
    return slot;
  });
  return { joins: bubbleJoins(slots), tucks: rowTucks(slots), stampsCompareWith, dividerAt };
}
