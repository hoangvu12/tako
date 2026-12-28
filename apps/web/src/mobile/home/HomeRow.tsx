import { memo, useRef } from "react";
import { GripVertical } from "../../icons";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { lastPreviewable, sidebarPreviewMessages } from "@/components/organisms/sidebar/sidebar-preview";
import { SidebarWorkingWord } from "@/components/organisms/sidebar/SidebarWorkingStep";
import { FadedWhenOffline } from "@/components/organisms/sidebar/SidebarRowMarkers";
import { busyOnRow } from "@/lib/bot-row";
import { stateForBot } from "@/lib/mascot";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { botColorOf } from "@/components/organisms/voice/call/CallBar";
import { useBotOnCall } from "@/components/organisms/voice/call/places";
import { useShownCall, useCallClock } from "@/components/organisms/voice/call/shown-call";
import { Icon } from "@/components/atoms/icons/Icon";
import { useLongPress } from "../ContextMenu";
import { listTime } from "../time";
import { type Entry, unreadRowLabel } from "./home-entry";
import { holdPressed } from "./opening-mark";

export const HomeRow = memo(function HomeRow({ entry, onOpen, onMenu, reordering = false, active = false }: { entry: Entry; onOpen: (id: string) => void; onMenu: (entry: Entry, rect: DOMRect, source: HTMLElement | null) => void; reordering?: boolean; active?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLongPress(ref, (rect) => onMenu(entry, rect, ref.current), !reordering);
  if (reordering) {
    return (
      <div data-home-reorder-row={entry.id} data-no-swipe="" className="flex items-center rounded-card [touch-action:pan-y]">
        <span className="min-w-0 flex-1"><RowFace entry={entry} /></span>
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center text-ink-tertiary"><GripVertical size={20} /></span>
      </div>
    );
  }
  return (
    <Pressable
      ref={ref}
      onClick={(event) => { holdPressed(event.currentTarget); onOpen(entry.id); }}
      aria-label={unreadRowLabel(entry.bot.name, entry)}
      aria-current={active ? "page" : undefined}
      className="mobile-row block w-full rounded-card text-left"
    >
      <RowFace entry={entry} />
    </Pressable>
  );
});

export function RowFace({ entry }: { entry: Entry }) {
  const { bot } = entry;
  const { deviceOffline: offline, device } = bot;
  const working = busyOnRow(bot), waiting = bot.activity === "waiting-on-you";
  const onCall = useBotOnCall(bot.id, null);
  const callStartedAt = useShownCall()?.call.startedAt;
  const callClock = useCallClock(onCall ? callStartedAt : undefined);
  return (
    <span className="flex min-h-[80px] items-center gap-3.5 px-3 py-3">
      <FadedWhenOffline bot={bot}><BotAvatar bot={bot} size={48} state={working ? "working" : stateForBot(bot) === "failed" ? "failed" : "idle"} animated={working} label="" /></FadedWhenOffline>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-title text-ink", entry.unread ? "font-semibold" : "font-normal")}>{bot.name}</span>
          {(callClock || entry.at > 0) && <span className={cn("shrink-0 text-label tabular-nums leading-[22px]", entry.unread ? "font-semibold text-ink" : "text-ink-tertiary")}>{callClock ?? listTime(entry.at)}</span>}
          {(waiting || entry.unread) && <span aria-hidden data-home-mark={waiting ? "waiting" : "unread"} className={cn("size-2.5 shrink-0 self-center rounded-full", waiting ? "bg-waiting" : "bg-ink")} />}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-lead leading-5", entry.unread ? "text-ink" : "text-ink-secondary")}>
            {onCall ? <span data-home-on-call="" className="flex items-center gap-1.5" style={{ color: botColorOf(bot) }}><Icon name="waveform" variant="filled" size={14} />{t("call.onCall")}</span>
              : offline ? t("otherDevice.offline.row", { device: device?.name ?? "" }) : working && !bot.waitingForTeammates && !waiting
              ? <SidebarWorkingWord bot={bot} last={lastPreviewable(sidebarPreviewMessages(bot))} />
              : entry.preview || " "}
          </span>
        </span>
      </span>
    </span>
  );
}
