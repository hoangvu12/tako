const COMPOSIO_KEYS = ["dusk-connected-apps", "dusk.composioConnect.apps", "dusk.composioConnect.pending"];

export function forgetComposio(): void {
  try {
    for (const key of COMPOSIO_KEYS) localStorage.removeItem(key);
  } catch { /* the browser blocks storage */ }
}
