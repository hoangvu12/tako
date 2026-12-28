import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "@/icons";

import { landOnSearchHit } from "@/lib/focus-message";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/ime-composing";
import { useMessageSearch } from "@/state/server-data/message-search";
import { useStore } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";
import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { TextButton } from "@/components/atoms/TextButton";

const MOST_FOUND = 100;

export function ChatFindBar({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const words = query.trim();
  const { hits, isWaiting, whyFailed, askAgain } = useMessageSearch(words, { limit: MOST_FOUND, threadId, typingPauseMs: 180 });
  const [chosen, setChosen] = useState(0);
  const index = Math.min(chosen, Math.max(hits.length - 1, 0));

  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    inputRef.current?.focus();
    inputRef.current?.select();
    const bar = barRef.current;
    // React 19.2.8 runs a layout cleanup before it removes the bar's DOM, so focus is still inside it here when find had it
    return () => {
      if (!bar?.contains(document.activeElement)) return;
      const back = opener?.isConnected ? opener : document.querySelector<HTMLElement>('[data-tour="composer"] textarea');
      back?.focus();
    };
  }, []);

  useEffect(() => {
    if (whyFailed) dispatch({ type: "error", message: friendlyError(whyFailed, t("chat.find.failed")), threadId });
  }, [dispatch, threadId, whyFailed]);

  const land = (next: number) => {
    const hit = hits[next];
    if (!hit) return;
    setChosen(next);
    void landOnSearchHit(hit, state, dispatch).catch((error) =>
      dispatch({ type: "error", message: friendlyError(error, t("chat.find.unavailable")), threadId }),
    );
  };
  const move = (delta: number) => {
    if (!hits.length) return;
    land((index + delta + hits.length) % hits.length);
  };

  const searchAgain = () => {
    inputRef.current?.focus();
    void askAgain();
  };

  const answeredWords = isWaiting || whyFailed ? "" : words;
  const landOnFirst = useEffectEvent(() => land(0));
  useEffect(() => {
    if (answeredWords) landOnFirst();
  }, [answeredWords]);

  return (
    <div ref={barRef} className="w-full px-5 pb-2">
      <div className="flex items-center gap-1.5 rounded-xl bg-panel px-2 py-1.5 shadow-sm">
        <Search size={14} className="shrink-0 text-ink-secondary" />
        <BareField
          ref={inputRef}
          dir="auto"
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (whyFailed) searchAgain();
              else move(event.shiftKey ? -1 : 1);
            }
          }}
          placeholder={t("chat.find.placeholder")}
          aria-label={t("chat.find.placeholder")}
          className="flex-1 px-1 text-label"
        />
        <span role="status" className="shrink-0 whitespace-nowrap text-small tabular-nums text-ink-secondary">
          <SteadyLabel align="start" words={[t("chat.find.searching"), t("chat.find.noResults"), t("usage.graph.retry"), t("chat.find.position", { index: MOST_FOUND, count: MOST_FOUND })]}>
            {isWaiting
              ? t("chat.find.searching")
              : words
                ? hits.length
                  ? t("chat.find.position", { index: index + 1, count: hits.length })
                  : whyFailed ? (
                    <TextButton look="danger" size="small" onClick={searchAgain} aria-label={t("chat.find.failed")} title={t("chat.find.failed")}>{t("usage.graph.retry")}</TextButton>
                  ) : t("chat.find.noResults")
                : ""}
          </SteadyLabel>
        </span>
        <IconButton label={t("chat.find.previous")} square size="tight" onClick={() => move(-1)} disabled={!hits.length}><ChevronUp size={14} /></IconButton>
        <IconButton label={t("chat.find.next")} square size="tight" onClick={() => move(1)} disabled={!hits.length}><ChevronDown size={14} /></IconButton>
        <IconButton label={t("chat.find.close")} square size="tight" onClick={onClose}><X size={14} /></IconButton>
      </div>
    </div>
  );
}
