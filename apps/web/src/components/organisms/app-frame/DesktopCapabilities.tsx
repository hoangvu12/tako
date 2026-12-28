import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { initialDesktopCapabilities, loadDesktopCapabilities } from "@/lib/desktop";

type DesktopState = {
  capabilities: DesktopCapabilities;
  ready: boolean;
};

export const DesktopContext = createContext<DesktopState>({
  capabilities: initialDesktopCapabilities(),
  ready: typeof window === "undefined" || !window.takoDesktop,
});

export function DesktopCapabilitiesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DesktopState>(() => ({
    capabilities: initialDesktopCapabilities(),
    ready: typeof window === "undefined" || !window.takoDesktop,
  }));

  useEffect(() => {
    let alive = true;
    void loadDesktopCapabilities().then((capabilities) => {
      if (alive) setState({ capabilities, ready: true });
    });
    return () => {
      alive = false;
    };
  }, []);

  return <DesktopContext.Provider value={state}>{children}</DesktopContext.Provider>;
}

const TRAFFIC_LIGHTS = { left: 16, width: 60, gapAfter: 12 };
export const MAC_TRAFFIC_LIGHT_CLEAR_X = TRAFFIC_LIGHTS.left + TRAFFIC_LIGHTS.width + TRAFFIC_LIGHTS.gapAfter;

export function useDesktopCapabilities(): DesktopState {
  return useContext(DesktopContext);
}

export function useCaptionChrome() {
  const { capabilities } = useDesktopCapabilities();
  return captionChrome(capabilities.windowChrome);
}

const DRAG_STYLE = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG_STYLE = { WebkitAppRegion: "no-drag" } as CSSProperties;

export type WindowDragProps = { "data-window-drag"?: ""; style?: CSSProperties };

export function roomForWindowButtons(windowChrome: DesktopCapabilities["windowChrome"]): Record<string, string> {
  if (windowChrome === "mac-inset") return { "--narrow-button-x": `${MAC_TRAFFIC_LIGHT_CLEAR_X - 4}px`, "--narrow-lead": `${MAC_TRAFFIC_LIGHT_CLEAR_X + 44}px` };
  if (windowChrome === "win-caption") return { "--caption-room": "136px", "--caption-top": "60px" };
  return {};
}

export function captionChrome(windowChrome: DesktopCapabilities["windowChrome"] | undefined) {
  const draggable = windowChrome === "win-caption" || windowChrome === "mac-inset";
  const dragProps: WindowDragProps = draggable ? { "data-window-drag": "", style: DRAG_STYLE } : {};
  return {
    dragProps,
    noDragStyle: draggable ? NO_DRAG_STYLE : undefined,
  };
}

export function WindowDragStrip() {
  const { dragProps } = useCaptionChrome();
  if (!dragProps.style) return null;
  return <div aria-hidden data-window-drag-strip {...dragProps} className="pointer-events-none absolute left-0 right-[var(--caption-room,0px)] top-0 h-[52px]" />;
}
