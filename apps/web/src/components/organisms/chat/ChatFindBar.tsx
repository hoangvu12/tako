import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "@/icons";

import { landOnSearchHit } from "@/lib/focus-message";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { useMessageSearch } from "@/state/server-data/message-search";
import { useStore } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";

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
  useEffect(() => {
    if (answeredWords) land(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answeredWords]);

  return (
    <div ref={barRef} className="w-full px-5 pb-2">
      <div className="flex items-center gap-1.5 rounded-xl bg-panel px-2 py-1.5 shadow-sm">
        <Search size={15} className="shrink-0 text-ink-secondary" />
        <input
          ref={inputRef}
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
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
          className="min-w-0 flex-1 bg-transparent px-1 text-[13px] text-ink outline-none placeholder:text-ink-tertiary"
        />
        <span role="status" className="shrink-0 whitespace-nowrap text-[12px] tabular-nums text-ink-secondary">
          <SteadyLabel align="start" words={[t("chat.find.searching"), t("chat.find.noResults"), t("usage.graph.retry"), t("chat.find.position", { index: MOST_FOUND, count: MOST_FOUND })]}>
            {isWaiting
              ? t("chat.find.searching")
              : words
                ? hits.length
                  ? t("chat.find.position", { index: index + 1, count: hits.length })
                  : whyFailed ? (
                    <button type="button" onClick={searchAgain} aria-label={t("chat.find.failed")} title={t("chat.find.failed")} className="cursor-pointer rounded text-danger hover:underline focus-visible:outline-2 focus-visible:outline-focus">{t("usage.graph.retry")}</button>
                  ) : t("chat.find.noResults")
                : ""}
          </SteadyLabel>
        </span>
        <button
          type="button"
          onClick={() => move(-1)}
          disabled={!hits.length}
          aria-label={t("chat.find.previous")}
          className="rounded-md p-1 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-30"
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          onClick={() => move(1)}
          disabled={!hits.length}
          aria-label={t("chat.find.next")}
          className="rounded-md p-1 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-30"
        >
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("chat.find.close")}
          className="rounded-md p-1 text-ink-secondary hover:bg-raised hover:text-ink"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
