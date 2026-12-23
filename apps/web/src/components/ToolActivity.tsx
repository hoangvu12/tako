import type { Message } from "@/state/store";
import type { Place } from "@/lib/place";
import { callView, noticeLine } from "@/lib/tool-call-view";
import type { MessageAttachmentContext } from "./AttachmentPreview";
import { ToolCallRow } from "./advanced/ToolCallRow";
import { EventRow } from "./EventRow";

/** One tool step on its own row (advanced mode only); `source` is the stored message a clipped step loads the rest from. */
export function ToolActivity({ tool, place = null, live = false, source, onCancel }: { tool: NonNullable<Message["tool"]>; place?: Place | null; live?: boolean; source?: MessageAttachmentContext; onCancel?: () => void }) {
  const notice = noticeLine(tool);
  if (notice) {
    return <EventRow botId="" line={{ icon: tool.ok === false ? { kind: "glyph", name: "exclamation-circle" } : null, words: notice, ring: false, arrow: true, tone: "quiet", opens: { kind: "text", text: notice } }} />;
  }
  return <ToolCallRow view={callView(tool, live)} place={place} source={source} clipped={tool.clipped} saved={tool.savedOutput} onCancel={live ? onCancel : undefined} />;
}
