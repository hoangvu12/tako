import { isRecord } from "../../../../packages/shared/json.ts";
import { trail } from "../../trail.ts";
import { backgroundWaitCapMs, WAKE_SETTLE_MS } from "./background-wait.ts";
import type { AcpConnection } from "./host.ts";
import type { AcpTurn } from "./turn-state.ts";

/** OpenCode 2 runs a helper in a session of its own that goes on after the bot's reply, and wakes the bot when it ends.
 * It reports on one only to an editor that says it understands (2.6.7):
 * https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/capabilities.ts */
export const HELPER_UPDATES = "opencode/child-session-updates";
const HELPER_UPDATE = "opencode/session/child_update";
const SHOWN = new Set<unknown>(["tool_call", "tool_call_update"]);
const CHECK_EVERY_MS = 250;

type Waiting = Pick<AcpTurn, "helperStateBySessionId" | "runningTools" | "asks" | "backgroundWait" | "stopQuietWatch" | "flushAssistantText">;
type Update = { sessionUpdate?: unknown };

export const helperRunning = (turn: Pick<AcpTurn, "helperStateBySessionId">): boolean => [...turn.helperStateBySessionId.values()].includes("running");

export function helperUpdate(turn: Pick<AcpTurn, "helperStateBySessionId" | "backgroundWait"> | null, message: { method?: string; params?: unknown }): Update | undefined {
  if (message.method !== HELPER_UPDATE || !isRecord(message.params)) return undefined;
  const { childSessionId, status, update } = message.params;
  if (typeof status === "string") turn?.helperStateBySessionId.set(String(childSessionId), status === "created" || status === "running" ? "running" : "ended");
  turn?.backgroundWait?.observe("helper");
  return isRecord(update) && SHOWN.has(update.sessionUpdate) ? update : undefined;
}

/** OpenCode 2 answers a steer of an idle session with "no running turn" before it reads the message, and refuses a
 * picture with nothing in it otherwise, so this asks without changing anything:
 * https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/turn.ts
 * https://github.com/sst/opencode/blob/v2.6.7/packages/cli/src/acp/prompt.ts */
export const botIsIdle = (acp: AcpConnection, sessionId: string): Promise<boolean> =>
  acp.request("_session/steering", { sessionId, prompt: [{ type: "image", data: "", mimeType: "image/png" }] }, 10_000)
    .then((answer) => answer?.reason === "noRunningTurn", () => false);

export function waitForHelpers(turn: Waiting, idle: () => Promise<boolean>, end: () => void): boolean {
  if (!turn.helperStateBySessionId.size) return false;
  turn.flushAssistantText();
  turn.stopQuietWatch?.();
  turn.stopQuietWatch = null;
  const startedAt = Date.now();
  let heardAt = startedAt, asking = false;
  const check = async () => {
    if (turn.asks.size || turn.runningTools.size) heardAt = Date.now();
    const quietMs = Date.now() - heardAt, heardBefore = heardAt;
    if (asking || quietMs < WAKE_SETTLE_MS) return;
    asking = true;
    const over = quietMs > backgroundWaitCapMs() || (!helperRunning(turn) && await idle() && heardAt === heardBefore);
    asking = false;
    if (!over || !turn.backgroundWait) return;
    trail("acp.helper_wait.ended", { ms: Date.now() - startedAt });
    end();
  };
  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  timer.unref();
  turn.backgroundWait = { observe: () => { heardAt = Date.now(); }, stop: () => clearInterval(timer) };
  trail("acp.helper_wait.started", { helpers: turn.helperStateBySessionId.size });
  return true;
}

export function stopHelpers(turn: Pick<AcpTurn, "helperStateBySessionId">, acp: AcpConnection): void {
  for (const [sessionId, state] of turn.helperStateBySessionId) if (state === "running") acp.request("session/close", { sessionId }, 10_000).catch(() => {});
}
