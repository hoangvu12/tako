import { savedHere } from "@/lib/saved";

const COMPOSIO_KEYS = ["tako-connected-apps", "tako.composioConnect.apps", "tako.composioConnect.pending"] as const;

export function forgetComposio(): void {
  try {
    for (const key of COMPOSIO_KEYS) savedHere().removeItem(key);
  } catch { /* the browser blocks storage */ }
}
