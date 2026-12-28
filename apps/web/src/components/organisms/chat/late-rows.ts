import { forgetLateRow, isLateRow, noteLateRow, noteSettledRow, type StopPress } from "@/lib/stop-turn";
import { shownReplyText } from "@/state/live-reply";
import type { Message } from "@/state/store";
import { isStoppedTurnName } from "../../../../../../packages/shared/client-cancel";

export function withoutLateRows(messages: Message[], press: StopPress | undefined, onScreen: ReadonlySet<string> | undefined): Message[] {
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  const said = press?.said ? flat(press.said) : "";
  let settled = false;
  const late = (message: Message) => {
    const words = message.role === "bot" && message.kind === "text" ? flat(message.text ?? "") : "";
    if (said && words && said.includes(words) && (isLateRow(message.id) || (onScreen && !onScreen.has(message.id)))) {
      forgetLateRow(message.id);
      noteSettledRow(message.id);
      settled = true;
      return false;
    }
    if (isLateRow(message.id)) return true;
    if (!press || !onScreen || onScreen.has(message.id) || message.role !== "bot" || message.kind === "compaction") return false;
    if (press.turnId && message.turnId && message.turnId !== press.turnId) return false;
    if (message.kind === "activity" && isStoppedTurnName(message.tool?.name ?? "")) return false;
    noteLateRow(message.id);
    return true;
  };
  const kept = messages.some(late) ? messages.filter((message) => !late(message)) : messages;
  if (!press?.said || settled || !onScreen) return kept;
  return [...kept, { id: `stop-said:${press.at}`, role: "bot", kind: "text", text: shownReplyText(press.said), at: press.at,
    ...(press.turnId ? { turnId: press.turnId } : {}) } as Message];
}
