import { useId, useState } from "react";
import { ChevronRight, Loader2 } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatTokens } from "@/lib/usage";
import type { Message } from "@/state/store";
import { ChatMarkdown } from "./ChatMarkdown";
import { SIMPLE_BOT_BUBBLE } from "./chat-bubble";

type Compacted = NonNullable<Message["compacted"]>;

export function compactedLine({ state, tokensBefore, tokensAfter }: Compacted): string {
  if (state === "done" && tokensAfter !== undefined) {
    return tokensBefore !== undefined
      ? t("chat.compacted.done", { before: formatTokens(tokensBefore), after: formatTokens(tokensAfter) })
      : t("chat.compacted.doneTo", { after: formatTokens(tokensAfter) });
  }
  if (state === "running") return tokensBefore !== undefined ? t("chat.compacted.running", { tokens: formatTokens(tokensBefore) }) : t("chat.compacted.runningUnknown");
  return t(state === "done" ? "chat.compacted.doneUnknown" : "chat.compacted.stopped");
}

const LINE = "flex h-7 min-w-0 items-center gap-1.5 rounded-[10px] px-2 text-[13px] leading-5 text-ink-tertiary";
const RULE = "h-px min-w-4 flex-1 basis-0 bg-ink/[0.12]";

export function CompactedDivider({ compacted }: { compacted: Compacted }) {
  const [open, setOpen] = useState(false);
  const summaryId = useId();
  const line = compactedLine(compacted);
  const summary = compacted.summary?.trim();
  return (
    <div className="flex w-full min-w-0 flex-col gap-2" data-compacted={compacted.state}>
      <div className="flex w-full min-w-0 items-center gap-3">
        <span aria-hidden="true" className={RULE} />
        {summary ? (
          <button type="button" aria-expanded={open} aria-controls={open ? summaryId : undefined} onClick={() => setOpen((value) => !value)}
            className={cn(LINE, "cursor-pointer transition-colors duration-[120ms] hover:bg-ink/[0.045] hover:text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
            <span className="min-w-0 truncate">{line}</span>
            <ChevronRight size={13} aria-hidden="true" className={cn("shrink-0", open && "rotate-90")} />
          </button>
        ) : (
          <span role="status" className={LINE}>
            {compacted.state === "running" && <Loader2 size={12} aria-hidden="true" className="shrink-0 animate-spin" />}
            <span className="min-w-0 truncate">{line}</span>
          </span>
        )}
        <span aria-hidden="true" className={RULE} />
      </div>
      {summary && open && (
        <div id={summaryId} data-chat-bubble="simple" className={cn(SIMPLE_BOT_BUBBLE, "max-w-full [overflow-wrap:anywhere]")}>
          <div className="chat-text"><ChatMarkdown text={summary} /></div>
        </div>
      )}
    </div>
  );
}
