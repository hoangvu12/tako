import { memo, useState, type KeyboardEvent } from "react";

import { BotAvatar } from "@/components/atoms/Avatar";
import { MenuContextTrigger } from "@/components/molecules/Menu";
import { RenameTitle } from "@/components/molecules/RenameTitle";
import { OnCallMark, useBotOnCall } from "@/components/organisms/voice/call/places";
import { Loader2 } from "@/icons";
import { busyOnRow } from "@/lib/bot-row";
import { cn } from "@/lib/cn";
import { useChiefStepOpen } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { markMoves } from "@/tako/director";
import { SIDEBAR_IDLE_BEATS } from "@/tako/engine";
import { useBotMarkState } from "./mascot-presence";
import { openListedBot } from "./open-listed-bot";
import { sameFields } from "./same";
import { useRenameAsked } from "./sidebar-requests";
import { FadedWhenOffline } from "./SidebarRowMarkers";
import { tileDragClass, tileDragHandlers, useTileDrag, type TileDragProps } from "./tile-drag";
import { useBotUnread } from "./unread-notice";
import { useBotRow, type BotRow } from "./use-bot-row";

const RING = "ring-2 ring-[var(--tile)]";

type TileProps = TileDragProps & { locale: string };

export const SidebarBotTile = memo(function SidebarBotTile({ botId, ...place }: TileProps & { botId: string }) {
  const row = useBotRow(botId);
  return row && <ShownTile row={row} {...place} />;
}, sameFields);

function ShownTile({ row, drag, dragging, drop, prevId, nextId }: TileProps & { row: BotRow }) {
  const { bot, selected, deleting, mascotMotion, liveCall, waiting, working, teammateWait, teammateWaitLabel, queued } = row;
  const { dispatch } = useStoreRef();
  const [renaming, setRenaming] = useState(false);
  const [renamesAsked, setRenamesAsked] = useState(0);
  useRenameAsked(bot.id, () => setRenamesAsked((count) => count + 1));
  const { unread, noticing } = useBotUnread(bot);
  const markState = useBotMarkState({ ...bot, busy: busyOnRow(bot) });
  const onLiveCall = useBotOnCall(bot.id, liveCall);
  const status = bot.deviceOffline ? t("otherDevice.offline.row", { device: bot.device?.name ?? "" }) : waiting ? t("sidebar.preview.waiting") : working ? t("chat.activity.working") : teammateWait ? teammateWaitLabel : queued ? t("task.queued") : "";
  const label = [bot.name, bot.chiefOfStaff ? t("sidebar.bot.chiefOfStaff") : "", onLiveCall ? t("call.onCall") : "", status, unread ? t("task.unread") : ""].filter(Boolean).join(" · ");
  const reorder = tileDragHandlers(bot.id, { drag, dragging, prevId, nextId });
  const open = () => openListedBot(dispatch, bot, selected);
  const rename = (name: string) => dispatch({ type: "updateBot", botId: bot.id, patch: { name } });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (renaming) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    } else {
      reorder.onKeyDown?.(event);
    }
  };
  const [pointerOn, setPointerOn] = useState(false);
  const dot = (testId: string, tone: string) => <span data-testid={testId} aria-hidden="true" className={cn("absolute -right-0.5 -top-0.5 size-3 rounded-full", tone, RING)} />;
  return (
    <MenuContextTrigger
      payload={bot.id}
      disabled={dragging || renaming}
      role={renaming ? undefined : "button"}
      tabIndex={renaming ? undefined : 0}
      data-sidebar-bot-row={bot.id}
      data-sidebar-tile="pinned"
      draggable={Boolean(drag) && !renaming}
      aria-label={renaming ? undefined : label}
      aria-current={selected && !renaming ? "page" : undefined}
      aria-busy={deleting || undefined}
      aria-keyshortcuts={drag ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
      {...reorder}
      onClick={() => { if (!renaming) open(); }}
      onKeyDown={onKeyDown}
      onPointerEnter={() => setPointerOn(true)}
      onPointerLeave={() => setPointerOn(false)}
      onPointerCancel={() => setPointerOn(false)}
      onDragStartCapture={() => setPointerOn(false)}
      className={cn(
        "flex h-[100px] w-[80px] shrink-0 cursor-default flex-col items-center rounded-[10px] bg-[var(--tile)] px-1 pt-2 transition-colors duration-150 not-forced-colors:outline-none",
        selected ? "[--tile:var(--color-raised)]" : "[--tile:var(--color-panel)] hover:[--tile:color-mix(in_srgb,var(--color-raised)_50%,var(--color-panel))]",
        tileDragClass({ drag, dragging, drop }),
      )}
    >
      <span data-morph={`bot:${bot.id}`} className="relative flex">
        <FadedWhenOffline bot={bot}>
          <BotAvatar
            bot={bot}
            state={markState}
            size={62}
            motion={mascotMotion?.kind ?? "none"}
            motionKey={mascotMotion?.nonce ?? 0}
            animated={working || noticing || markMoves(markState)}
            hovered={pointerOn}
            idleBeats={SIDEBAR_IDLE_BEATS}
          />
        </FadedWhenOffline>
        {onLiveCall ? (
          <span data-testid="live-call-badge" className={cn("absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-success", RING)}>
            <OnCallMark size="tile" />
          </span>
        ) : waiting ? (
          <span data-testid="waiting-dot" aria-hidden="true" className={cn("absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-warning text-[11px] font-black leading-none text-panel", RING)}>!</span>
        ) : working ? dot("working-dot", "bg-success")
          : teammateWait ? dot("teammate-wait-dot", "bg-accent")
          : queued ? dot("queued-dot", "bg-ink-tertiary")
          : unread ? dot("unread-dot", "bg-accent")
          : null}
        {deleting && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-panel/60 text-ink-secondary">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="mt-1.5 flex w-full min-w-0 justify-center">
        <RenameTitle
          value={bot.name}
          editRequest={renamesAsked}
          onCommit={rename}
          onEditingChange={setRenaming}
          className="min-w-0 truncate text-center text-[13px] font-medium leading-4 text-ink"
          inputClassName="w-full rounded bg-inset px-1 text-center text-[13px] font-medium leading-4 touch:text-[13px]"
        />
      </span>
    </MenuContextTrigger>
  );
}

export function SidebarNoBots() {
  const chiefStep = useChiefStepOpen();
  const hasOwnBots = useStorePart((state) => state.bots.some((bot) => !bot.hidden && !bot.defaultBot));
  if (!chiefStep || hasOwnBots) return null;
  return <p data-sidebar-empty="" className="px-5 pt-4 text-[13px] leading-[18px] text-ink-tertiary">{t("onboarding.shell.noBots")}</p>;
}

export function SidebarTileGrid({ botIds, locale }: { botIds: readonly string[]; locale: string }) {
  const order = useTileDrag(botIds);
  return (
    <div data-sidebar-tiles="" className="flex max-h-[40vh] flex-wrap justify-center gap-1 overflow-y-auto px-2 pb-4 pt-2.5" {...order.frameProps}>
      {botIds.map((botId) => <SidebarBotTile key={botId} botId={botId} locale={locale} {...order.dragProps(botId)} />)}
      <span role="status" className="sr-only">{order.moved}</span>
    </div>
  );
}
