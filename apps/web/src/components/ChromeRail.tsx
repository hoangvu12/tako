import { useEffect } from "react";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { wearSkin } from "@/lib/skins";
import { DesktopCapabilitiesProvider } from "./DesktopCapabilities";

export function ChromeRail() {
  usePageLanguage(effectiveLanguage(useLanguageChoice(), undefined));
  // The page beside the rail chose its skin: the rail wears the same one.
  useEffect(() => window.takoDesktop?.rail?.onSkin?.(wearSkin), []);
  return <DesktopCapabilitiesProvider><div data-chrome-rail className="h-full" /></DesktopCapabilitiesProvider>;
}
