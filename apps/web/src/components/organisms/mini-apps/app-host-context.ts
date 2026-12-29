import { appVersion } from "@/lib/app-links";
import { readColorScheme } from "@/lib/color-scheme";
import { activeLocale } from "@/lib/i18n";
import type { AppHostContext } from "../../../../../../packages/shared/app-frame/bridge";
import { pageVariables } from "../../../../../../packages/shared/app-frame/theme";

export function appStyleVariables(root: Element | null = typeof document === "undefined" ? null : document.documentElement): Record<string, string> {
  const style = root && typeof getComputedStyle === "function" ? getComputedStyle(root) : null;
  return pageVariables((token) => style?.getPropertyValue(token));
}

export function appMaxHeight(): number {
  const viewport = window.innerHeight > 0 ? window.innerHeight : 1_000;
  return Math.max(48, Math.round(Math.min(720, viewport * 0.7)));
}

function matches(query: string): boolean {
  try { return typeof matchMedia === "function" && matchMedia(query).matches; } catch { return false; }
}

export function appPlatform(): "desktop" | "web" {
  return window.takoDesktop ? "desktop" : "web";
}

export function appThemeContext(): Pick<AppHostContext, "theme" | "styles"> {
  return { theme: readColorScheme(), styles: { variables: appStyleVariables() } };
}

export function appHostContext(args: { width: number; maxHeight: number }): AppHostContext {
  return {
    ...appThemeContext(),
    displayMode: "inline",
    availableDisplayModes: ["inline"],
    containerDimensions: { width: Math.round(args.width), maxHeight: Math.round(args.maxHeight) },
    locale: activeLocale(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    platform: appPlatform(),
    deviceCapabilities: { touch: matches("(pointer: coarse)") || (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0), hover: matches("(hover: hover)") },
    userAgent: `Tako/${appVersion()}`,
  };
}
