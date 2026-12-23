/** How long the agent's stdio proxy waits for the harness to answer one browser, computer or data call. */
export const HARNESS_PROXY_TIMEOUT_MS = 130_000;
/** An engine's own limit on one computer call, above the proxy's so the proxy's answer always arrives. */
export const COMPUTER_TOOL_TIMEOUT_SECONDS = HARNESS_PROXY_TIMEOUT_MS / 1_000 + 10;
/** How long the same proxy waits for one connected-apps call, which holds while the person reads a card. */
export const APPS_PROXY_TIMEOUT_MS = 595_000;
/** An engine's own limit on one connected-apps call, above the proxy's. */
export const APPS_TOOL_TIMEOUT_SECONDS = APPS_PROXY_TIMEOUT_MS / 1_000 + 10;
/** Everything the harness does for one call fits in this, so its answer reaches the proxy before the proxy gives up. */
export const HARNESS_CALL_BUDGET_MS = 120_000;
