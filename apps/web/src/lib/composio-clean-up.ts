const COMPOSIO_KEYS = ["dusk-connected-apps", "dusk.composioConnect.apps", "dusk.composioConnect.pending"];

/** Removes the app lists an earlier version kept in this browser. */
export function forgetComposio(): void {
  try {
    for (const key of COMPOSIO_KEYS) localStorage.removeItem(key);
  } catch { /* the browser blocks storage */ }
}
