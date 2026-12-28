import { memo, useRef } from "react";
import { Star } from "../../icons";
import type { Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { FadedWhenOffline } from "@/components/organisms/sidebar/SidebarRowMarkers";
import { busyOnRow } from "@/lib/bot-row";
import { botShowsUnread } from "@/lib/bot-unread";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useLongPress } from "../ContextMenu";
import type { Entry } from "./home-entry";
import { holdPressed } from "./opening-mark";

export const PinnedTile = memo(function PinnedTile({ entry, onOpen, onMenu }: { entry: Entry; onOpen: (id: string) => void; onMenu: (entry: Entry, rect: DOMRect, source: HTMLElement | null, pinnedTile: boolean) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const bot = entry.bot;
  useLongPress(ref, (rect) => onMenu(entry, rect, ref.current, true));
  return (
    <Pressable ref={ref} onClick={(event) => { holdPressed(event.currentTarget); onOpen(bot.id); }} className="mobile-press flex w-[84px] shrink-0 flex-col items-center gap-1.5 rounded-[20px] py-1" aria-label={bot.activity === "waiting-on-you" ? `${bot.name}, ${t("sidebar.grok.needsAttention")}` : botShowsUnread(bot) ? t("mobile.home.unreadChat", { name: bot.name }) : bot.name}>
      <PinnedTileFace bot={bot} />
    </Pressable>
  );
});

export function PinnedTileFace({ bot }: { bot: Bot }) {
  const unread = botShowsUnread(bot), working = busyOnRow(bot), waiting = bot.activity === "waiting-on-you";
  return (
    <span className="flex w-[84px] flex-col items-center gap-1.5 py-1">
      <span className="relative">
        <FadedWhenOffline bot={bot}><BotAvatar bot={bot} size={76} state={working ? "working" : "idle"} animated={working} label="" /></FadedWhenOffline>
        {bot.chiefOfStaff && (
          <span aria-hidden className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full bg-[var(--identity-orange)] text-white ring-[3px] ring-app">
            <Star size={12} fill="currentColor" strokeWidth={0} />
          </span>
        )}
        {(waiting || unread) && <span aria-hidden data-home-mark={waiting ? "waiting" : "unread"} className={cn("absolute right-0.5 top-0.5 size-3 rounded-full ring-[3px] ring-app", waiting ? "bg-waiting" : "bg-ink")} />}
      </span>
      <span className={cn("line-clamp-2 w-full break-words text-center text-label leading-4", unread ? "font-semibold text-ink" : "font-medium text-ink-secondary")}>{bot.name}</span>
    </span>
  );
}
