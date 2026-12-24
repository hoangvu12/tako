import { savedHere } from "@/lib/saved";

const COMPOSIO_KEYS = ["dusk-connected-apps", "dusk.composioConnect.apps", "dusk.composioConnect.pending"] as const;

export function forgetComposio(): void {
  try {
    for (const key of COMPOSIO_KEYS) savedHere().removeItem(key);
  } catch { /* the browser blocks storage */ }
}
