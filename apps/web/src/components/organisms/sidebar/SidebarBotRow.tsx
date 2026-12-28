import { memo, useEffect, useMemo, useState } from "react";

import { MenuContextTrigger, MenuTrigger } from "@/components/molecules/Menu";
import { RenameField } from "@/components/molecules/RenameTitle";
import { OnCallMark, useBotOnCall } from "@/components/organisms/voice/call/places";
import { Loader2, MoreHorizontal } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { lastNonReceipt } from "@/lib/receipts";
import { localizedRelativeTime } from "@/lib/relative-time";
import { stepKey } from "@/lib/sidebar-bot-drop";
import { botActivityAt } from "@/lib/sidebar-layout";
import { formatTime, type Bot, type Message } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { awayFromMainThread } from "@/state/thread-navigation";
import { showsOwnPicture } from "../../../../../../packages/shared/bot-avatar";
import { useMainThreadLine } from "./main-thread-line";
import { listedMessages, openListedBot } from "./open-listed-bot";
import { sameFields } from "./same";
import { useRenameAsked } from "./sidebar-requests";
import { botRowDropClass, type BotRowDrag } from "./use-sidebar-bot-drag";
import { botPreview, lastLine, waitingLine, withNewerPreview } from "./sidebar-preview";
import { SidebarRowFace } from "./SidebarRowFace";
import { RowEndMark, rowSurface, RowStatusText, type RowMark } from "./SidebarRowMarkers";
import { ShortcutBadge, useShortcutSlot } from "./SidebarShortcutHold";
import { SidebarWorkingWord, useWorkingLabel } from "./SidebarWorkingStep";
import { useBotUnread } from "./unread-notice";
import { useBotRow, type BotRow } from "./use-bot-row";
import { useShortAgo } from "./use-short-ago";

export interface RowPlace {
  rail: boolean;
  main?: boolean;
  skippedByTab?: boolean;
  drag?: BotRowDrag;
  stepsByKey?: boolean;
  lifted?: boolean;
  locale: string;
}

const ROW_PRESS = "[--row-ease:cubic-bezier(.22,1,.36,1)] [transition:transform_200ms_var(--row-ease),width_200ms_var(--row-ease),padding_200ms_var(--row-ease)]";
const ROW_ACTIONS = "pointer-events-none absolute right-2 top-1 flex size-7 items-center justify-center rounded-lg text-ink-secondary opacity-0 transition-[opacity,background-color,color] duration-[180ms] ease-out hover:bg-raised hover:text-ink group-focus-seen:pointer-events-auto group-focus-seen:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100 max-md:pointer-events-auto max-md:right-1 max-md:top-0 max-md:size-10 max-md:rounded-full max-md:opacity-70 touch:pointer-events-auto touch:opacity-70";

function useListedMessages(bot: Bot): Message[] {
  const { threadId, tasks, messages, activeLeafId, previewMessages, transcriptLoaded, transcriptStale } = bot;
  return useMemo(() => listedMessages({ threadId, tasks, messages, activeLeafId, previewMessages, transcriptLoaded, transcriptStale }), [threadId, tasks, messages, activeLeafId, previewMessages, transcriptLoaded, transcriptStale]);
}

function useRowPreview(row: BotRow, visible: Message[], { rail, onCall }: { rail: boolean; onCall: boolean }): string {
  const { bot, engine, mainThreadEngine, waiting, working, teammateWait, teammateWaitLabel, queued } = row;
  const engines = engine ? [engine] : [];
  const shown = useMemo(() => withNewerPreview(visible, bot.previewMessages), [visible, bot.previewMessages]);
  const workingLabel = useWorkingLabel(bot, !rail && working);
  const mainLine = useMainThreadLine(bot, !rail && awayFromMainThread(bot) && !lastLine(bot, shown, engines), mainThreadEngine ? [mainThreadEngine] : []);
  if (waiting) {
    const asked = waitingLine(bot, shown, engines).trim();
    return asked ? t("sidebar.grok.waiting", { text: asked }) : t("sidebar.preview.waiting");
  }
  if (onCall) return t("call.onCall");
  if (teammateWait) return teammateWaitLabel;
  if (working) return workingLabel ?? lastLine(bot, shown, engines);
  return queued ? t("task.queued") : botPreview(bot, shown, engines) || mainLine;
}

function rowMark({ bot, waiting, working, teammateWait, queued }: BotRow, unread: boolean): RowMark | null {
  if (waiting) return "waiting";
  if (working) return showsOwnPicture(bot) ? "working" : unread ? "unread" : null;
  return teammateWait ? "teammate" : queued ? "queued" : unread ? "unread" : null;
}

function wideRowName({ bot, waiting, working }: BotRow, { main, unread, ago }: { main: boolean; unread: boolean; ago: string }): string {
  return [
    bot.name,
    main ? t("sidebar.grok.mainBot") : "",
    waiting ? t("sidebar.grok.needsAttention") : working ? t("sidebar.grok.working") : unread ? t("sidebar.grok.unreadActivity") : "",
    ago ? localizedRelativeTime(botActivityAt(bot), activeLocale()) : "",
  ].filter(Boolean).join(", ");
}

function railRowName({ bot, deleting, waiting, working, teammateWait, teammateWaitLabel, queued }: BotRow, { main, unread, onCall }: { main: boolean; unread: boolean; onCall: boolean }): string {
  if (deleting) return t("sidebar.bot.deletingAria", { name: bot.name });
  return [
    bot.name,
    bot.title?.trim(),
    main ? t("sidebar.grok.mainBot") : "",
    bot.chiefOfStaff ? t("sidebar.bot.chiefOfStaff") : "",
    onCall ? t("call.onCall") : "",
    waiting ? t("sidebar.preview.waiting") : working ? t("chat.activity.working") : teammateWait ? teammateWaitLabel : queued ? t("task.queued") : "",
    unread ? t("task.unread") : "",
  ].filter(Boolean).join(" · ");
}

export const SidebarBotRow = memo(function SidebarBotRow({ botId, ...place }: RowPlace & { botId: string }) {
  const row = useBotRow(botId);
  return row && <ShownRow row={row} {...place} />;
}, sameFields);

function ShownRow({ row, rail, main = false, skippedByTab = false, drag, stepsByKey = false, lifted = false }: RowPlace & { row: BotRow }) {
  const { bot, selected, deleting, waiting, working, teammateWait, queued, liveCall } = row;
  const { dispatch } = useStoreRef();
  const [renaming, setRenaming] = useState(false);
  useRenameAsked(bot.id, () => setRenaming(true));
  useEffect(() => { if (rail) setRenaming(false); }, [rail]);
  const visible = useListedMessages(bot);
  const last = lastNonReceipt(visible);
  const { unread } = useBotUnread(bot);
  const onCall = useBotOnCall(bot.id, liveCall);
  const ago = useShortAgo(botActivityAt(bot));
  const preview = useRowPreview(row, visible, { rail, onCall });
  const slot = useShortcutSlot(bot.id, !rail && !renaming && !deleting);
  const mark = rowMark(row, unread);
  const bold = unread && !waiting;
  const open = () => openListedBot(dispatch, bot, selected);

  return (
    <div className={cn("group relative", drag && !renaming && "select-none", botRowDropClass(lifted))} data-bot-reorder-row={drag ? bot.id : undefined} data-bot-lifted={lifted || undefined}
      {...(drag && !renaming ? drag.row(bot.id) : {})} title={rail ? bot.name : undefined}>
      <MenuContextTrigger payload={bot.id} disabled={lifted || renaming}
        role={renaming ? undefined : "button"}
        tabIndex={renaming ? undefined : !rail && skippedByTab ? -1 : 0}
        aria-description={!rail && !renaming && !deleting ? preview : undefined}
        aria-label={renaming ? undefined : rail ? railRowName(row, { main, unread, onCall }) : deleting ? undefined : wideRowName(row, { main, unread, ago })}
        aria-busy={deleting || undefined} aria-keyshortcuts={drag && stepsByKey ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        aria-current={selected && !renaming ? "page" : undefined}
        data-sidebar-bot-row={bot.id}
        data-row-unread={unread || undefined}
        onClick={() => { if (!renaming) open(); }}
        onKeyDown={(event) => {
          if (renaming) return;
          const step = drag && stepsByKey ? stepKey(event) : null;
          if (drag && step) { event.preventDefault(); drag.step(bot.id, step); return; }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
          }
        }}
        onDoubleClick={!rail && !renaming && !deleting ? () => setRenaming(true) : undefined}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-[12px] p-2 text-left leading-[normal] tracking-[0.24px] not-forced-colors:outline-none", ROW_PRESS, rowSurface(selected),
          rail ? "h-[58px]" : "md:h-[58px] max-md:rounded-2xl max-md:py-2.5",
        )}
      >
        <SidebarRowFace row={row} rail={rail} main={main} mark={mark} onCall={onCall} />
        {!rail && <div data-row-words className="flex min-w-0 flex-1 flex-col gap-px">
          <div className={cn("flex items-baseline justify-between gap-2", slot ? "pr-11" : "group-focus-seen:pr-7 group-has-[[data-bot-actions][aria-expanded=true]]:pr-7 touch:pr-7 max-md:pr-7")}>
            <span className={cn("flex min-w-0 grow items-center gap-1.5 truncate text-[14px] leading-5 tracking-[0.01em] text-ink", bold ? "font-semibold" : "font-medium")}>
              {renaming ? <RenameField
                value={bot.name}
                onEnd={(name) => {
                  setRenaming(false);
                  if (name) dispatch({ type: "updateBot", botId: bot.id, patch: { name } });
                }}
                className="h-5 w-full p-0 text-[14px] font-medium leading-5 tracking-[0.01em] touch:text-[14px]"
              /> : <span dir="auto" data-tip-clipped={bot.name} className="self-baseline truncate">{bot.name}</span>}
            </span>
            {renaming ? null
              : onCall ? <OnCallMark size="row" bot={bot} since={liveCall?.startedAt} />
              : ago ? <span data-row-ago="" className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{ago}</span>
              : last && <span className="hidden shrink-0 text-[12px] tabular-nums text-ink-secondary transition-opacity max-md:inline">{formatTime(last.at)}</span>}
            {slot && <ShortcutBadge n={slot} />}
          </div>
          <div className={cn("flex items-center justify-between gap-2", slot && "pr-11")}>
            {deleting ? (
              <span role="status" className="flex min-w-0 items-center gap-1.5 truncate text-[13px] leading-[18px] text-ink-secondary">
                <Loader2 size={12} className="shrink-0 animate-spin" />
                {t("sidebar.bot.deletingRow")}
              </span>
            ) : (
              <span className={cn("flex min-w-0 items-center gap-1.5 truncate text-[13px] leading-[18px] tracking-[0.015em]", waiting ? "text-waiting-ink" : bold && !working && !teammateWait && !queued ? "text-ink" : "text-ink-secondary")}>
                {working && !queued ? <SidebarWorkingWord bot={bot} last={last} />
                  : <span dir="auto" className="truncate">{bot.deviceOffline ? t("otherDevice.offline.row", { device: bot.device?.name ?? "" }) : preview}</span>}
              </span>
            )}
            {main && mark && <RowEndMark mark={mark} />}
          </div>
          <RowStatusText working={working} unread={unread} />
          {main && <span className="sr-only">{t("sidebar.grok.mainBot")}</span>}
        </div>}
      </MenuContextTrigger>
      {!renaming && rail && unread && (
        <span className="pointer-events-none absolute bottom-1 left-1 size-2 rounded-full border border-panel bg-accent" />
      )}
      {!renaming && !deleting && !rail && (
        <MenuTrigger payload={bot.id} data-bot-actions={bot.id} aria-label={t("sidebar.bot.actions", { name: bot.name })} title={t("sidebar.bot.actions", { name: bot.name })} className={ROW_ACTIONS}>
          <MoreHorizontal size={15} />
        </MenuTrigger>
      )}
      {deleting && rail && (
        <span className="pointer-events-none absolute bottom-1 right-1 rounded-full bg-card p-1 text-ink-secondary">
          <Loader2 size={12} className="animate-spin" />
        </span>
      )}
    </div>
  );
}
