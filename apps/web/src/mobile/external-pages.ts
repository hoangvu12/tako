import { useEffect } from "react";
import { setExternalPages } from "@/lib/app-links";
import type { MobilePlatform } from "./platform";

export function useExternalPages(platform: MobilePlatform): void {
  useEffect(() => {
    if (!platform.native) return;
    setExternalPages({ open: (url) => platform.openExternal(url), close: () => platform.closeBrowser?.() });
    return () => setExternalPages(null);
  }, [platform]);
}
