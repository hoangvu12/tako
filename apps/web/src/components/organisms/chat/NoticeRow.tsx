import { noticeLine } from "@/lib/tool-call-view";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { EventRow } from "./EventRow";

export function NoticeRow({ message: { tool } }: { message: Message }) {
  const { botId } = useChatRows();
  const words = tool && noticeLine(tool);
  if (!words) return null;
  return <EventRow botId={botId} line={{ icon: tool.ok === false ? { kind: "glyph", name: "exclamation-circle" } : null, words, ring: false, arrow: true, tone: "quiet", opens: { kind: "text", text: words } }} />;
}
