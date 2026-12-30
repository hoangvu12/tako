import { GitBranch, Wrench } from "@/icons";
import { formatTime } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { SearchHit } from "@/lib/search-hit";
import { landOnSearchHit } from "@/lib/focus-message";
import { friendlyError } from "@/lib/plain-error";
import { useMessageSearch } from "@/state/server-data/message-search";
import { MissingDevicesLine } from "@/components/molecules/MissingDevicesLine";
import { Problem } from "@/components/molecules/Problem";
import { NoteRow } from "@/components/molecules/Row";

export const MIN_QUERY = 2;
const EVERY_CHAT = { limit: 40, typingPauseMs: 250 };

function HitFace({ botId }: { botId: SearchHit["botId"] }) {
  const bot = useStorePart((state) => state.bots.find((one) => one.id === botId));
  return bot
    ? <BotAvatar bot={bot} state="idle" size={26} animated={false} />
    : <span className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-raised text-[11px] text-ink-secondary">#</span>;
}

export function SearchResults({ query, onLanded }: { query: string; onLanded: () => void }) {
  const { state, dispatch } = useStoreRef();
  const q = query.trim();
  const { hits, missingDevices, isWaiting, whyFailed } = useMessageSearch(q.length < MIN_QUERY ? "" : q, EVERY_CHAT);

  if (q.length < MIN_QUERY) return null;

  const land = async (hit: SearchHit) => {
    try {
      await landOnSearchHit(hit, state(), dispatch);
      onLanded();
    } catch (e) {
      dispatch({ type: "error", message: friendlyError(e) });
    }
  };

  return (
    <div className="mt-2 border-t border-transparent pt-2 [--row-fill:transparent] [--row-x:12px]">
      <div className="px-3 pb-1 text-small font-medium text-ink-secondary">
        {t("search.messages")}{isWaiting || whyFailed ? "" : ` · ${hits.length}${hits.length === EVERY_CHAT.limit ? "+" : ""}`}
      </div>
      {whyFailed && <Problem at="inline" className="px-3 py-2">{t("search.unavailable")}</Problem>}
      {!isWaiting && !whyFailed && hits.length === 0 && !missingDevices.length && <NoteRow><span role="status">{t("search.none", { query: q })}</span></NoteRow>}
      {hits.map((hit) => {
        const before = hit.snippet.slice(0, hit.matchStart);
        const match = hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength);
        const after = hit.snippet.slice(hit.matchStart + hit.matchLength);
        return (
          <Pressable
            key={`${hit.threadId}:${hit.messageId}`}
            onClick={() => void land(hit)}
            className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-raised/60"
          >
            <HitFace botId={hit.botId} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5 text-[12px] text-ink-secondary">
                <span className="truncate font-medium text-ink">{hit.from ?? hit.name}</span>
                <span className="ml-auto shrink-0 tabular-nums">{formatTime(hit.at)}</span>
              </span>
              <span dir="auto" className={cn("mt-0.5 line-clamp-2 text-label leading-snug", hit.role === "user" ? "text-ink" : "text-ink-secondary")}>
                {hit.kind === "activity" && <Wrench size={11} className="mr-1 inline text-ink-secondary" />}
                {before}
                <mark className="rounded-sm bg-accent/25 px-0.5 text-ink">{match}</mark>
                {after}
              </span>
              {!hit.onActivePath && (
                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-secondary">
                  <GitBranch size={10} /> {t("search.otherVersion")}
                </span>
              )}
            </span>
          </Pressable>
        );
      })}
      <MissingDevicesLine devices={missingDevices} className="px-3" />
    </div>
  );
}
