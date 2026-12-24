import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { cacheDesktopCapabilities, initialDesktopCapabilities, loadDesktopCapabilities } from "@/lib/desktop";

type DesktopState = {
  capabilities: DesktopCapabilities;
  ready: boolean;
};

export const DesktopContext = createContext<DesktopState>({
  capabilities: initialDesktopCapabilities(),
  ready: typeof window === "undefined" || !window.duskDesktop,
});

export function DesktopCapabilitiesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DesktopState>(() => ({
    capabilities: initialDesktopCapabilities(),
    ready: typeof window === "undefined" || !window.duskDesktop,
  }));

  useEffect(() => {
    let alive = true;
    let eventRevision = 0;
    const unsubscribe = window.duskDesktop?.onCapabilitiesChanged?.((capabilities) => {
      eventRevision += 1;
      if (alive) setState({ capabilities: cacheDesktopCapabilities(capabilities), ready: true });
    });
    const initialRevision = eventRevision;
    void loadDesktopCapabilities().then((capabilities) => {
      if (alive && eventRevision === initialRevision) {
        setState({ capabilities, ready: true });
      }
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  return <DesktopContext.Provider value={state}>{children}</DesktopContext.Provider>;
}

/** macOS's traffic lights span 16-76px of the window: nothing clickable starts before this, counted from the window's
 * left edge. */
export const MAC_TRAFFIC_LIGHT_CLEAR_X = 88;

export function useDesktopCapabilities(): DesktopState {
  return useContext(DesktopContext);
}

/**
 * Electron zooms or minimizes on a double-click in a hiddenInset window's drag region, so no handler is needed.
 * styles.css opts the controls inside a drag region back out.
 */
export function useCaptionChrome() {
  const { capabilities } = useDesktopCapabilities();
  return captionChrome(capabilities.windowChrome);
}

// SAFETY: Electron's -webkit-app-region is not in React's CSSProperties type; the renderer accepts it as an inline
// style.
const DRAG_STYLE = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG_STYLE = { WebkitAppRegion: "no-drag" } as CSSProperties;

export type WindowDragProps = { "data-window-drag"?: ""; style?: CSSProperties };

/** The system's or the app's own window buttons lie over the page's corner: the traffic lights over its left end, where a
 * narrow window's bot list button and chat header start past them (--narrow-button-x, --narrow-lead), and Windows' three
 * over its right end (WindowCaptionButtons), where whatever row ends there stops before them (--caption-room). */
export function roomForWindowButtons(windowChrome: DesktopCapabilities["windowChrome"]): CSSProperties | undefined {
  // SAFETY: CSS custom properties are not in React's CSSProperties type; React writes them as they are.
  if (windowChrome === "mac-inset") return { "--narrow-button-x": `${MAC_TRAFFIC_LIGHT_CLEAR_X - 4}px`, "--narrow-lead": `${MAC_TRAFFIC_LIGHT_CLEAR_X + 44}px` } as CSSProperties;
  if (windowChrome === "win-caption") return { "--caption-room": "136px" } as CSSProperties;
  return undefined;
}

/** A window with no title bar of its own: the page's headers drag it. */
export function captionChrome(windowChrome: DesktopCapabilities["windowChrome"] | undefined) {
  const windowsCaption = windowChrome === "win-caption";
  const draggable = windowsCaption || windowChrome === "mac-inset";
  const dragProps: WindowDragProps = draggable ? { "data-window-drag": "", style: DRAG_STYLE } : {};
  return {
    windowsCaption,
    draggable,
    dragProps,
    dragStyle: draggable ? DRAG_STYLE : undefined,
    noDragStyle: draggable ? NO_DRAG_STYLE : undefined,
  };
}

export function WindowDragStrip() {
  const { dragProps } = useCaptionChrome();
  if (!dragProps.style) return null;
  return <div aria-hidden data-window-drag-strip {...dragProps} className="pointer-events-none absolute inset-x-0 top-0 h-[52px]" />;
}
