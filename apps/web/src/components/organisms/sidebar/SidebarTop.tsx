import { memo, type RefObject } from "react";

import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";
import { PHONE_TOP_BUTTON, SIMPLE_TOP_BUTTON } from "@/components/atoms/SidebarSimpleTop";
import { GlassBar } from "@/components/molecules/GlassScrollFrame";
import { openCommandPalette } from "@/components/organisms/app-frame/CommandPalette";
import { Plus } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useStoreRef } from "@/state/store-ref";
import { SidebarProfileMenu } from "./SidebarProfileMenu";
import { SidebarSyncing } from "./SidebarSyncing";
import { SidebarNoBots, SidebarTileGrid } from "./SidebarTiles";
import { SidebarToggle } from "./SidebarToggle";
import { usePinnedBots } from "./use-sidebar-order";
import { useWindowDrag } from "./window-drag";

const MAC_TRAFFIC_LIGHT_CENTER_Y = 23;

export function SearchAndNewBot({ newBotRef }: { newBotRef: RefObject<HTMLButtonElement | null> }) {
  const { dispatch } = useStoreRef();
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const mayAdd = useOwnerOrAdmin() !== false;
  return (
    <>
      {!phone && (
        <Pressable data-sidebar-search-toggle onClick={openCommandPalette} aria-label={t("sidebar.grok.search")} title={t("sidebar.grok.search")} className={SIMPLE_TOP_BUTTON}>
          <Icon name="search" size={16} />
        </Pressable>
      )}
      {mayAdd && (
        <Pressable ref={newBotRef} onClick={() => dispatch({ type: "newBot" })} aria-label={t("sidebar.newBotSimple")} title={t("sidebar.newBotSimple")} className={phone ? PHONE_TOP_BUTTON : SIMPLE_TOP_BUTTON}>
          {phone ? <Plus size={20} strokeWidth={2} /> : <Icon name="plus" size={16} />}
        </Pressable>
      )}
    </>
  );
}

function PinnedTiles({ locale }: { locale: string }) {
  const botIds = usePinnedBots();
  return botIds.length > 0 ? <SidebarTileGrid botIds={botIds} locale={locale} /> : <SidebarNoBots />;
}

export const SidebarTop = memo(function SidebarTop({ rail, newBotRef, locale }: { rail: boolean; newBotRef: RefObject<HTMLButtonElement | null>; locale: string }) {
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const { trafficLights, drags, keeps } = useWindowDrag();
  const wide = !rail && !phone;
  return (
    <GlassBar edge="top">
      <div
        data-sidebar-top-row
        className={cn(
          "flex",
          rail && trafficLights ? "flex-col gap-2.5 pb-2 pl-5 pt-3.5" : rail || wide ? "h-[60px] items-center pl-5 pr-4" : "items-center pl-4 pr-[var(--caption-room,0.5rem)]",
          phone && !trafficLights && "h-12 max-md:h-16",
        )}
        style={phone && trafficLights ? { ...drags, height: MAC_TRAFFIC_LIGHT_CENTER_Y * 2 } : drags}
      >
        {phone ? (
          <div className="shrink-0" style={keeps}><SidebarProfileMenu /></div>
        ) : trafficLights ? (
          <div aria-hidden="true" data-traffic-light-space className={rail ? "h-3.5" : "w-[72px] shrink-0 md:w-[calc(72px_-_var(--rail-beside,0px))]"} />
        ) : null}
        {!phone && <SidebarToggle style={keeps} />}
        {!rail && <div data-sidebar-top-slot className="flex min-w-0 flex-1 items-center justify-end pe-1.5"><SidebarSyncing /></div>}
        {!rail && <div data-sidebar-top-buttons className="flex w-fit shrink-0 gap-2" style={keeps}><SearchAndNewBot newBotRef={newBotRef} /></div>}
      </div>
      {wide && <PinnedTiles locale={locale} />}
    </GlassBar>
  );
});
