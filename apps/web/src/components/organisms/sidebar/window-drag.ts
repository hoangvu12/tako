import type { CSSProperties } from "react";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";

const DRAGS_WINDOW = { WebkitAppRegion: "drag" } as CSSProperties;
const KEEPS_WINDOW = { WebkitAppRegion: "no-drag" } as CSSProperties;

export function useWindowDrag() {
  const { windowChrome } = useDesktopCapabilities().capabilities;
  const drawnByUs = windowChrome !== "native";
  return {
    trafficLights: windowChrome === "mac-inset",
    drags: drawnByUs ? DRAGS_WINDOW : undefined,
    keeps: drawnByUs ? KEEPS_WINDOW : undefined,
  };
}
