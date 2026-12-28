import { useEffect, useRef, type RefObject } from "react";
import type { ScreenControl } from "@/components/organisms/computers/ComputerFullscreen";
import { t } from "@/lib/i18n";
import { frameOf } from "../glass/frames";
import type { TakeoverGlassButton, TakeoverGlassButtonId, TakeoverGlassState } from "../glass/overlays";
import { haptic } from "../haptics";
import type { MobilePlatform } from "../platform";
import { toNativeMenu, type TakeoverMenuItem } from "./takeover-menu";
import { controlTitle } from "./TakeoverControlButton";

export function useTakeoverGlass(platform: MobilePlatform, shellRef: RefObject<HTMLElement | null>, shown: {
  control: ScreenControl | null;
  landscape: boolean;
  helpOpen: boolean;
  moreItems: readonly TakeoverMenuItem[];
  clipboardItems: readonly TakeoverMenuItem[];
  onKeyboard?: () => void;
  onExit: () => void;
  openHelp: () => void;
}) {
  const latest = useRef(shown);
  latest.current = shown;
  const syncSoon = useRef<(() => void) | null>(null);

  useEffect(() => {
    const glass = platform.glass;
    if (!glass?.takeover) return;
    const html = document.documentElement;
    let frame = 0;
    let fresh = 20;
    let count = 0;
    let last = "";

    const buildState = (): TakeoverGlassState | null => {
      const root = shellRef.current;
      const current = latest.current;
      if (!root || current.helpOpen || document.querySelector(".mobile-sheet-layer")) return null;
      const buttons: TakeoverGlassButton[] = [];
      const add = (id: TakeoverGlassButtonId, spec: Omit<TakeoverGlassButton, "id" | "frame">) => {
        const el = root.querySelector<HTMLElement>(`[data-takeover-glass="${id}"]`);
        if (!el) return;
        const rect = frameOf(el);
        if (rect.w <= 0 || rect.h <= 0) return;
        buttons.push({ id, frame: rect, ...spec });
      };
      add("back", { label: t("common.back"), symbol: "chevron.left", symbolSize: 17, symbolWeight: "semibold" });
      add("help", { label: t("desktopViewer.help"), symbol: "questionmark", symbolSize: 17, symbolWeight: "semibold" });
      if (current.moreItems.length > 0) {
        add("more", {
          label: t("desktopViewer.more"),
          symbol: "ellipsis",
          symbolSize: 17,
          symbolWeight: "semibold",
          menu: toNativeMenu(current.moreItems),
        });
      }
      if (current.clipboardItems.length > 0) {
        add("clipboard", {
          label: t("desktopViewer.clipboard"),
          symbol: "list.clipboard",
          symbolSize: 17,
          symbolWeight: "medium",
          menu: toNativeMenu(current.clipboardItems),
        });
      }
      if (current.control) {
        const c = current.control;
        const action = c.held ? c.onDone : c.onTake;
        const title = controlTitle(c);
        add("control", {
          label: title,
          title,
          compact: current.landscape,
          disabled: Boolean(c.busy),
          busy: Boolean(!c.held && c.pending),
          interactive: Boolean(action),
        });
      }
      if (current.onKeyboard) {
        add("keyboard", { label: t("desktopViewer.keyboard"), symbol: "keyboard", symbolSize: 17, symbolWeight: "medium" });
      }
      return buttons.length ? { buttons } : null;
    };

    const sync = () => {
      const next = buildState();
      const key = JSON.stringify(next);
      if (key === last) return;
      last = key;
      if (next) html.dataset.nativeGlassTakeover = "";
      else delete html.dataset.nativeGlassTakeover;
      glass.takeover!(next);
    };

    const wake = () => {
      fresh = 20;
      sync();
    };
    syncSoon.current = wake;

    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (document.hidden) return;
      count += 1;
      if (fresh > 0) fresh -= 1;
      else if (count % 15 !== 0) return;
      sync();
    };

    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(wake) : null;
    if (shellRef.current) resizeObserver?.observe(shellRef.current);
    window.addEventListener("resize", wake);
    const stop = glass.onEvent((event) => {
      const current = latest.current;
      if (event.type === "takeoverTap") {
        switch (event.target) {
          case "back": haptic("back"); current.onExit(); break;
          case "help": current.openHelp(); break;
          case "control": {
            const action = current.control?.held ? current.control.onDone : current.control?.onTake;
            if (action && !current.control?.busy) { haptic("tap"); action(); }
            break;
          }
          case "keyboard":
            if (current.onKeyboard) { haptic("tap"); current.onKeyboard(); }
            break;
        }
      } else if (event.type === "takeoverMenu") {
        const items = event.target === "more" ? current.moreItems : event.target === "clipboard" ? current.clipboardItems : [];
        items.find((item) => item.key === event.key)?.onSelect(event.text);
      }
    });

    sync();
    frame = requestAnimationFrame(tick);
    return () => {
      syncSoon.current = null;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", wake);
      stop();
      delete html.dataset.nativeGlassTakeover;
      glass.takeover!(null);
    };
  }, [platform]);

  useEffect(() => {
    syncSoon.current?.();
  });
}
