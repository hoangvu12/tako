import { useEffect, useEffectEvent, useRef, useState, type MouseEvent } from "react";
import { motion, type MotionStyle } from "motion/react";
import { createPortal } from "react-dom";

import { GlassBar, GlassScrollFrame } from "@/components/molecules/GlassScrollFrame";
import { StartFreshHost } from "@/components/organisms/settings/StartFresh";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { isSidebarToggle } from "@/lib/keyboard-shortcuts";
import { setSidebarDensity, useSidebarDensity } from "@/lib/sidebar-preferences";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useStoreRef } from "@/state/store-ref";
import { useRailMorph } from "./sidebar-motion";
import { SidebarBotWindows } from "./SidebarBotWindows";
import { usePhoneDrawer } from "./SidebarDrawer";
import { SidebarFooter } from "./SidebarFooter";
import { SidebarList } from "./SidebarList";
import { SidebarPhoneBar } from "./SidebarPhoneBar";
import { SidebarResizeHandle, useSidebarWidth } from "./SidebarResizeHandle";
import { SidebarTeamLibrary } from "./SidebarTeamLibrary";
import { useSidebarToggle } from "./SidebarToggle";
import { SearchAndNewBot, SidebarTop } from "./SidebarTop";
import { useWindowDrag } from "./window-drag";

const RAIL_WIDTH = 80;

const opensAChat = (target: EventTarget) =>
  target instanceof Element && !(target instanceof HTMLInputElement) && target.closest("[data-sidebar-bot-row], [data-sidebar-hero]") !== null;

export function Sidebar({ open, onClose, beside }: {
  beside: number;
  open: boolean;
  onClose: () => void;
}) {
  const locale = activeLocale();
  const { dispatch } = useStoreRef();
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const rail = useSidebarDensity() === "icons";
  const newBotRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const drawer = usePhoneDrawer({ phone, open, onClose, ref: sidebarRef });
  const sizing = useSidebarWidth({ sidePanelOpen: false, sidebarRef });
  const morph = useRailMorph(sidebarRef);
  const { keeps } = useWindowDrag();
  const [query, setQuery] = useState("");
  const [clearQuery] = useState(() => () => setQuery(""));
  useEffect(() => { if (!phone) setQuery(""); }, [phone]);

  const { toggle } = useSidebarToggle();
  const onKey = useEffectEvent((event: KeyboardEvent) => { if (isSidebarToggle(event)) { event.preventDefault(); toggle(); } });
  useEffect(() => {
    if (phone) return;
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phone]);

  return (
    <motion.aside
      {...drawer.props}
      onClickCapture={drawer.guardClick}
      ref={sidebarRef} data-sidebar-root={!phone || open ? "" : undefined}
      tabIndex={-1}
      aria-label={t("sidebar.aria")}
      data-native-view-overlay
      data-sidebar data-tip-side={rail ? "right" : undefined}
      onClick={(event: MouseEvent) => { if (phone && open && opensAChat(event.target)) onClose(); }}
      style={{ ...drawer.props.style, ["--beside-sidebar" as string]: `${beside}px`, ["--sidebar-width" as string]: `${sizing.width}px` } as MotionStyle}
      className={cn(
        "relative flex h-full shrink-0 flex-col border-r-[0.5px] border-transparent bg-panel",
        sizing.resizing && !sizing.snapping ? "transition-none" : "transition-[width] duration-[calc(500ms*var(--motion-scale,1))] ease-(--tako-spring-soft) motion-reduce:transition-none",
        rail ? "w-[80px]" : "w-[288px] md:w-[var(--sidebar-width)]",
        "md:max-w-[calc(100vw-var(--beside-sidebar))]",
        "max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-full max-md:border-r-0 max-md:bg-app",
        !phone && !open && "max-md:-translate-x-full",
      )}
    >
      <SidebarBotWindows rail={rail} drawerOpen={open} onCloseDrawer={onClose} sidebarRef={sidebarRef}>
        <GlassScrollFrame className="flex-1" fade>
          <SidebarTop rail={rail} newBotRef={newBotRef} locale={locale} />
          {!phone && <SidebarResizeHandle sizing={sizing} sidebarRef={sidebarRef} avatars={rail} avatarsWidth={RAIL_WIDTH}
            onAvatars={(avatars) => morph(() => {
              if (!avatars) dispatch({ type: "openSidebar" });
              setSidebarDensity(avatars ? "icons" : "comfortable");
            })} style={keeps} />}
          <SidebarList query={query} onLanded={clearQuery} sidebarRef={sidebarRef} locale={locale} />
          <GlassBar edge="bottom">
            {rail && <div data-sidebar-rail-buttons className="flex flex-col items-start gap-2 pl-5 pt-2" style={keeps}><SearchAndNewBot newBotRef={newBotRef} /></div>}
            {phone && !rail ? <SidebarPhoneBar query={query} onQuery={setQuery} /> : <SidebarFooter rail={rail} locale={locale} />}
          </GlassBar>
        </GlassScrollFrame>
      </SidebarBotWindows>
      <SidebarTeamLibrary returnFocusRef={newBotRef} />
      {drawer.scrim && createPortal(drawer.scrim, document.body)}
      <StartFreshHost />
    </motion.aside>
  );
}
