import { useEffect } from "react";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { wearSkin } from "@/lib/skins";
import { DesktopCapabilitiesProvider } from "./DesktopCapabilities";

/** The rail's page (main's chrome-rail.mjs), in the skin and language of the app. */
export function ChromeRail() {
  usePageLanguage(effectiveLanguage(useLanguageChoice(), undefined));
  // The page beside the rail chose its skin: the rail wears the same one.
  useEffect(() => window.duskDesktop?.rail?.onSkin?.(wearSkin), []);
  return <DesktopCapabilitiesProvider><div data-chrome-rail className="h-full" /></DesktopCapabilitiesProvider>;
}
