import { memo, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { botActivityAt } from "@/lib/sidebar-layout";
import { api, openBot, visibleMessages, type Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import type { StoreRef } from "@/state/store-ref-context";

import { BotAvatar } from "@/components/atoms/Avatar";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { createMenuController, MenuContextTrigger, MenuRows, SharedMenu } from "@/components/molecules/Menu";
import { botPreview } from "./sidebar-preview";
import { rowSurface } from "./SidebarRowMarkers";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { sameContent } from "./same";
import { useBotRow, type BotRow } from "./use-bot-row";
import { useShortAgo } from "./use-short-ago";
import { savedHere } from "@/lib/saved";

const archivedMenu = createMenuController<string>();

export const ARCHIVED_OPEN_KEY = "tako.sidebarArchivedOpen";

function loadOpen(): boolean {
  try {
    return savedHere().getItem(ARCHIVED_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

function saveOpen(open: boolean) {
  try {
    savedHere().setItem(ARCHIVED_OPEN_KEY, open ? "1" : "0");
  } catch {
  }
}

export function archivedSidebarBots(bots: readonly Bot[]): Bot[] {
  return bots.filter((bot) => bot.hidden && !bot.movedTo);
}

async function unarchive({ dispatch }: StoreRef, botId: string) {
  try {
    const response = await api(`/api/bots/${botId}`, { method: "PATCH", body: JSON.stringify({ hidden: false }) });
    dispatch({ type: "botPatched", bot: response.bot });
  } catch (cause) {
    dispatch({ type: "error", message: friendlyError(cause) });
  }
}

const ArchivedRow = memo(function ArchivedRow({ botId }: { botId: string; locale: string }) {
  const row = useBotRow(botId);
  return row && <ShownArchivedRow row={row} />;
});

function ShownArchivedRow({ row: { bot, engine, selected } }: { row: BotRow }) {
  const store = useStoreRef();
  const { dispatch } = store;
  const ago = useShortAgo(botActivityAt(bot));
  const preview = botPreview(bot, visibleMessages(bot), engine ? [engine] : []);
  return (
    <div className="group relative" data-sidebar-archived-row={bot.id}>
      <MenuContextTrigger
        payload={bot.id}
        role="button"
        tabIndex={0}
        aria-label={t("sidebar.archived.rowAria", { name: bot.name })}
        aria-description={preview || undefined}
        aria-current={selected ? "page" : undefined}
        onClick={() => openBot(dispatch, bot)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openBot(dispatch, bot);
          }
        }}
        className={cn("flex w-full items-center gap-2.5 rounded-[12px] p-2 text-left md:h-[58px] not-forced-colors:outline-none", rowSurface(selected))}
      >
        <span className="flex shrink-0 opacity-60 transition-opacity duration-150 group-hover:opacity-100 group-focus-seen:opacity-100">
          <BotAvatar bot={bot} size={40} animated={false} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-px opacity-60 transition-opacity duration-150 group-hover:opacity-100 group-focus-seen:opacity-100">
          <span className="flex items-baseline justify-between gap-2 group-hover:pr-7 group-focus-seen:pr-7 touch:pr-7 max-md:pr-7">
            <span className="truncate text-body font-medium tracking-[0.01em] text-ink">{bot.name}</span>
            {ago && <span data-row-ago="" className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{ago}</span>}
          </span>
          {preview && <span dir="auto" className="truncate pr-7 text-label tracking-[0.015em] text-ink-secondary">{preview}</span>}
        </div>
      </MenuContextTrigger>
      <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 opacity-0 transition-opacity duration-[180ms] ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-focus-seen:pointer-events-auto focus-within:opacity-100 group-focus-seen:opacity-100 touch:pointer-events-auto touch:opacity-70">
        <IconButton square size="row" label={t("sidebar.archived.unarchiveBot", { name: bot.name })} data-sidebar-unarchive={bot.id} onClick={() => void unarchive(store, bot.id)}>
          <Icon name="arrow-u-up-left" size={15} />
        </IconButton>
      </span>
    </div>
  );
}

export function SidebarArchivedSection({ locale }: { locale: string }) {
  const store = useStoreRef();
  const [open, setOpen] = useState(loadOpen);
  const archived = useStorePart((state) => archivedSidebarBots(state.bots).map(({ id, name }) => ({ id, name })), sameContent);
  if (archived.length === 0) return null;
  const toggle = () => setOpen((was) => { saveOpen(!was); return !was; });
  return (
    <div data-sidebar-section-id="builtin:archived" className="flex flex-col gap-1">
      <SidebarSectionHeader id="builtin:archived" name={t("sidebar.archived.section")} count={archived.length} collapsed={!open} onToggle={toggle} locale={locale} />
      {open && (
        <SharedMenu
          controller={archivedMenu}
          label={(botId) => archived.find((bot) => bot.id === botId)?.name ?? t("sidebar.archived.section")}
          triggerArea={archived.map(({ id }) => <ArchivedRow key={id} botId={id} locale={locale} />)}
        >
          {(botId) => <MenuRows rows={[{ key: "unarchive", label: t("sidebar.archived.unarchive"), icon: <Icon name="arrow-u-up-left" size={16} />, onSelect: () => unarchive(store, botId) }]} />}
        </SharedMenu>
      )}
    </div>
  );
}
