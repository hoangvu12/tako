import { useSyncExternalStore } from "react";
import { savedHereIfAllowed } from "@/lib/saved";

export type UsageDisplay = "used" | "left";

export const USAGE_DISPLAY_KEY = "tako-usage-display";

const display = savedChoice<UsageDisplay>(USAGE_DISPLAY_KEY, (saved) => (saved === "left" ? "left" : "used"), (choice) => choice);

export const readUsageDisplay = display.read;
export const setUsageDisplay = display.save;
export const useUsageDisplay = (): UsageDisplay => display.useChoice();

export function shownShare(usedPercent: number, display: UsageDisplay): number {
  const used = Math.min(100, Math.max(0, Math.round(usedPercent)));
  return display === "left" ? 100 - used : used;
}
