import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

import { whyNotOnline, type DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../../device-link/route.ts";
import { HARNESS_CALL_BUDGET_MS } from "../../harness-budget.ts";
import { inWords, openDesktopSession, type DesktopAnswer, type DesktopProgram, type DesktopSession } from "./desktop-session.ts";
import { DESKTOP_TOOLS, programCall } from "./desktop-tools.ts";
import { keptSessions } from "./kept-sessions.ts";

const CALL_LIMIT_MS = HARNESS_CALL_BUDGET_MS - 20_000;
const CANCEL_LIMIT_MS = 5_000;
const IDLE_MS = 5 * 60_000;
const LOOK_FIRST = "Part of it may have happened: look at the screen before you repeat it.";

const wireId = z.string().min(1).max(200);
const deviceTurn = z.strictObject({ chat: wireId, turn: wireId });
const deviceCall = deviceTurn.extend({
  id: wireId,
  bot: z.strictObject({ id: wireId, name: z.string().min(1).max(200), color: z.string().regex(/^#[0-9a-f]{6}$/i) }),
  tool: z.enum(DESKTOP_TOOLS),
  arguments: z.record(z.string(), z.unknown()),
});
const refusal = z.strictObject({ refused: z.enum(["ask", "never", "stopped", "locked", "no-app", "unsupported"]) });
const answer: z.ZodType<DesktopAnswer> = z.object({
  content: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("image"), data: z.string(), mimeType: z.string() }),
  ])),
  isError: z.boolean(),
});

const callRoute = linkRoute("device-control-call", deviceCall, z.union([refusal, answer]));
const cancelRoute = linkRoute("device-control-cancel", z.strictObject({ id: wireId }), z.object({ running: z.boolean() }));
const endTurnRoute = linkRoute("device-control-end-turn", deviceTurn, z.object({}));

export type DeviceTurn = z.infer<typeof deviceTurn>;
export type DeviceCall = Omit<z.infer<typeof deviceCall>, "id">;
/** The call never ran. */
export type DeviceRefusal = z.infer<typeof refusal>;

export function startDeviceControl(deps: {
  link: DeviceLink;
  /** agent-desktop on this device; null on a device without a screen for bots */
  program: Pick<DesktopProgram, "command" | "args" | "env"> | null;
  /** Security: every call on this device passes here before anything runs. */
  mayRun(call: DeviceCall & { from: string }): Promise<DeviceRefusal | null>;
  turnEnded(turn: DeviceTurn & { from: string }): void;
}) {
  const { link } = deps;
  const kept = keptSessions(`tako-${link.id}`);
  const program = deps.program && { ...deps.program, realMouse: "asked" as const, sessionName: kept.name, forget: kept.forget };
  if (program) kept.forgetAll();
  const sessions = new Map<string, { session: DesktopSession; idle: NodeJS.Timeout }>();
  const running = new Map<string, DeviceTurn & { from: string; stop: AbortController }>();

  function endSession(key: string): void {
    const open = sessions.get(key);
    if (!open) return;
    sessions.delete(key);
    clearTimeout(open.idle);
    void open.session.close();
  }

  function sessionFor(key: string, { name, color }: DeviceCall["bot"], on: DesktopProgram): DesktopSession {
    const open = sessions.get(key) ?? { session: openDesktopSession(on, { label: name, accent: color }), idle: setTimeout(() => endSession(key), IDLE_MS).unref() };
    sessions.set(key, open);
    open.idle.refresh();
    return open.session;
  }

  async function runHere({ id, ...call }: z.infer<typeof deviceCall>, from: string): Promise<DesktopAnswer | DeviceRefusal> {
    if (!program) return { refused: "unsupported" };
    const asked = programCall(call.tool, call.arguments);
    if ("refused" in asked) return inWords(asked.refused);
    const sessionKey = `${from}:${call.chat}`;
    const stop = new AbortController();
    running.set(`${from}:${id}`, { from, chat: call.chat, turn: call.turn, stop });
    try {
      const refused = await deps.mayRun({ ...call, from });
      if (refused) return refused;
      return await sessionFor(sessionKey, call.bot, program).call(asked, AbortSignal.any([stop.signal, AbortSignal.timeout(CALL_LIMIT_MS)]));
    } catch (error) {
      if (stop.signal.aborted) return inWords(`Stopped. ${LOOK_FIRST}`);
      if (error instanceof DOMException && error.name === "TimeoutError") return inWords(`Stopped after ${CALL_LIMIT_MS / 1_000} seconds. ${LOOK_FIRST}`);
      endSession(sessionKey);
      return inWords(`${error instanceof Error ? error.message : String(error)} ${LOOK_FIRST}`);
    } finally {
      running.delete(`${from}:${id}`);
    }
  }

  function cancelHere(id: string, from: string): { running: boolean } {
    const call = running.get(`${from}:${id}`);
    call?.stop.abort();
    return { running: call !== undefined };
  }

  function endTurnHere({ chat, turn }: DeviceTurn, from: string): void {
    for (const call of running.values()) if (call.from === from && call.chat === chat && call.turn === turn) call.stop.abort();
    deps.turnEnded({ chat, turn, from });
  }

  link.handle(callRoute, (call, caller) => runHere(call, caller.id));
  link.handle(cancelRoute, async ({ id }, caller) => cancelHere(id, caller.id));
  link.handle(endTurnRoute, async (turn, caller) => {
    endTurnHere(turn, caller.id);
    return {};
  });

  const deviceAt = (deviceId: string) => link.devices().find((device) => device.id === deviceId);

  /** A silent device would keep the call open until its time limit. */
  async function goneOffline(deviceId: string, settled: AbortSignal): Promise<never> {
    const wasOnline = deviceAt(deviceId)?.online;
    for (;;) {
      await sleep(500, undefined, { signal: settled });
      const device = deviceAt(deviceId);
      if (wasOnline && !device?.online) throw new DeviceLinkError(504, device ? whyNotOnline(device) : "That computer is no longer one of your devices.");
    }
  }

  return {
    async call(deviceId: string, call: DeviceCall, signal: AbortSignal): Promise<DesktopAnswer | DeviceRefusal> {
      if (signal.aborted) return inWords("Stopped before it began. Nothing happened.");
      const asked = { id: randomUUID(), ...call };
      const here = deviceId === link.id;
      const settled = new AbortController();
      const cancel = async () => {
        while (!settled.signal.aborted) {
          const { running: found } = here ? cancelHere(asked.id, link.id)
            : await link.call(deviceId, cancelRoute, { id: asked.id }, { timeoutMs: CANCEL_LIMIT_MS }).catch(() => ({ running: false }));
          if (found) return;
          await sleep(200);
        }
      };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        if (here) return await runHere(asked, link.id);
        return await Promise.race([link.call(deviceId, callRoute, asked, { timeoutMs: HARNESS_CALL_BUDGET_MS }), goneOffline(deviceId, settled.signal)]);
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        const neverArrived = error.status === 503 || error.status < 500;
        return inWords(`${error.message} ${neverArrived ? "Nothing happened there." : LOOK_FIRST}`);
      } finally {
        settled.abort();
        signal.removeEventListener("abort", cancel);
      }
    },
    async endTurn(deviceId: string, turn: DeviceTurn): Promise<void> {
      if (deviceId === link.id) return endTurnHere(turn, link.id);
      await link.call(deviceId, endTurnRoute, turn);
    },
  };
}
