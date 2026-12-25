export const RESTART_TOOL = "restart_browser";
export const BATCH_TOOL = "agent_browser_batch";
export const closesItsTabs = (name: string) => name === "agent_browser_close" || name === RESTART_TOOL;
export const isBrowserTool = (name: string) => name.startsWith("agent_browser_") || name === RESTART_TOOL;

export const MAX_BATCH_STEPS = 200;
export const MAX_BATCH_MS = 60_000;
export const MAX_BATCH_PICTURES = 3;
