import { useEffect, useSyncExternalStore } from "react";
import { readSkinChoice, subscribeSkin, THEME_SKINS } from "@/lib/skins";
import type { MobilePlatform } from "./platform";

export function usePhoneAppearance(platform: MobilePlatform, sheetOpen: boolean) {
  const skin = useSyncExternalStore(subscribeSkin, readSkinChoice, () => "system");
  useEffect(() => {
    const apply = () => platform.setStatusBar?.((sheetOpen && !platform.chrome) || document.documentElement.dataset.skin === THEME_SKINS.dark ? "light" : "dark");
    apply();
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const later = () => setTimeout(apply, 0);
    system?.addEventListener("change", later);
    return () => system?.removeEventListener("change", later);
  }, [platform, skin, sheetOpen]);

  useEffect(() => platform.setAppearance?.(skin === THEME_SKINS.dark ? "dark" : skin === THEME_SKINS.light ? "light" : "system"), [platform, skin]);
}
