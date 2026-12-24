import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

import { COMPUTER_MAY, type ComputerUseView } from "../../../../packages/shared/computer-use.ts";
import { whyNotOnline, type DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../../device-link/route.ts";
import { HARNESS_CALL_BUDGET_MS } from "../../harness-budget.ts";
import type { DeviceCall, DeviceControl } from "../device-computers.ts";
import type { ComputerApp } from "./computer-app.ts";
import { deviceFiles } from "./device-files.ts";
import { inWords, openDesktopSession, type DesktopAnswer, type DesktopProgram, type DesktopSession } from "./desktop-session.ts";
import { DESKTOP_TOOLS, programCall, programTool } from "./desktop-tools.ts";
import { keptSessions } from "./kept-sessions.ts";
import { computerPermissions } from "./permissions.ts";

const CALL_LIMIT_MS = HARNESS_CALL_BUDGET_MS - 20_000;
const CANCEL_LIMIT_MS = 5_000;
const IDLE_MS = 5 * 60_000;
const BY_THE_PERSON = "stopped by the person";
const LOOK_FIRST = "Part of it may have happened: look at the screen before you repeat it.";
const TYPING = "The person is typing on this computer, so nothing ran. Try again in a moment.";
/** What these do is undone when the pointer or the front window goes back to where the person had it. */
const STAYS = ["hover", "mouse-move", "focus-window", "right-click"].map(programTool);

const wireId = z.string().min(1).max(200);
const deviceTurn = z.strictObject({ chat: wireId, turn: wireId });
const deviceCall = deviceTurn.extend({
  id: wireId,
  bot: z.strictObject({ id: wireId, name: z.string().min(1).max(200), color: z.string().regex(/^#[0-9a-f]{6}$/i) }),
  tool: wireId,
  arguments: z.record(z.string(), z.unknown()),
});
const refusal = z.strictObject({ refused: z.enum(["ask", "never", "stopped", "locked", "no-app", "unsupported", "older-version"]) });
const answer: z.ZodType<DesktopAnswer> = z.object({
  content: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("image"), data: z.string(), mimeType: z.string() }),
  ])),
  isError: z.boolean(),
});
const useView: z.ZodType<ComputerUseView> = z.object({
  unavailable: z.enum(["no-app", "locked", "unsupported"]).nullable(),
  bots: z.array(z.object({ botId: z.string(), may: z.enum(COMPUTER_MAY) })),
});

const callRoute = linkRoute("device-control-call", deviceCall, z.union([refusal, answer]));
const cancelRoute = linkRoute("device-control-cancel", z.strictObject({ id: wireId }), z.object({ running: z.boolean() }));
const endTurnRoute = linkRoute("device-control-end-turn", deviceTurn, z.object({}));
const viewRoute = linkRoute("device-control-view", z.strictObject({}), useView);
/** Security: these two write what a bot may do here. Only another device of the person reaches them, and its server calls
 * them only for a person's own answer. */
const allowRoute = linkRoute("device-control-allow", z.strictObject({ bot: wireId, chat: wireId, answer: z.enum(["always", "chat"]) }), z.object({}));
const changeRoute = linkRoute("device-control-change", z.strictObject({ bot: wireId, may: z.enum(COMPUTER_MAY) }), useView);

type DeviceTurn = z.infer<typeof deviceTurn>;
/** The call never ran. */
type DeviceRefusal = z.infer<typeof refusal>;

interface Use {
  chat: string;
  turn: string;
  bot: string;
  idle: NodeJS.Timeout;
  desktop?: DesktopSession;
}

interface Running extends DeviceTurn {
  from: string;
  stop: AbortController;
  answered: Promise<unknown>;
}

const inTheLog = (error: unknown) => { console.warn(`[device-control] ${error instanceof Error ? error.message : String(error)}`); };

export function startDeviceControl({ link, app, dataDir, ...deps }: {
  link: DeviceLink;
  app: ComputerApp;
  /** agent-desktop on this device; null where the app brings none */
  program: Pick<DesktopProgram, "command" | "args" | "env"> | null;
  dataDir: string;
}): DeviceControl & { saveFile: ReturnType<typeof deviceFiles> } {
  const permissions = computerPermissions(dataDir);
  const kept = keptSessions(`tako-${link.id}`);
  const program = deps.program && { ...deps.program, realMouse: "asked" as const, sessionName: kept.name, forget: kept.forget };
  if (program) kept.forgetAll();
  const uses = new Map<string, Use>();
  const running = new Map<string, Running>();

  const unavailable = async () => await app.unavailable() ?? (program ? null : "unsupported" as const);
  const viewHere = async (): Promise<ComputerUseView> => ({ unavailable: await unavailable(), bots: permissions.bots() });

  function closeDesktop(use: Use): void {
    void use.desktop?.close();
    use.desktop = undefined;
  }

  function endUse(key: string): void {
    const use = uses.get(key)!;
    uses.delete(key);
    clearTimeout(use.idle);
    closeDesktop(use);
    app.done(use.chat).catch(inTheLog);
  }

  function useFor(key: string, { chat, turn, bot }: DeviceCall): Use {
    const use = uses.get(key) ?? { chat, turn, bot: bot.id, idle: setTimeout(() => endUse(key), IDLE_MS).unref() };
    uses.set(key, use);
    use.turn = turn;
    use.idle.refresh();
    return use;
  }

  app.onStopped((chats) => {
    for (const [key, use] of uses) {
      closeDesktop(use);
      if (!chats.includes(use.chat)) continue;
      for (const call of running.values()) if (call.chat === use.chat) call.stop.abort(BY_THE_PERSON);
      uses.delete(key);
      clearTimeout(use.idle);
      permissions.stop(use);
    }
  });

  /** Security: every call on this device goes through here, so nothing runs that the person didn't allow, can't see or can't stop. */
  async function guarded(
    { id, key, stop, ...call }: DeviceCall & { id: string; key: string; stop: AbortSignal },
    how: { real: boolean; stays: boolean },
    run: (use: Use, signal: AbortSignal) => Promise<DesktopAnswer>,
  ): Promise<DesktopAnswer | DeviceRefusal> {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(CALL_LIMIT_MS)]);
    const { chat, turn, bot } = call;
    let began = false;
    try {
      const refused = permissions.refusal({ bot: bot.id, chat, turn });
      if (refused) return { refused: refused === "ask" ? await unavailable() ?? refused : refused };
      const use = useFor(key, call);
      const said = await app.begin({ call: id, chat, turn, bot, real: how.real });
      if (said === "busy") return inWords(TYPING);
      if (said !== "go") return { refused: said };
      began = true;
      try { return await run(use, signal); } finally { await app.end(id, how.stays).catch(inTheLog); }
    } catch (error) {
      if (stop.reason === BY_THE_PERSON) return inWords("The person stopped you on this computer during this call. Part of it may have happened. Nothing more runs there in this turn.");
      const why = stop.aborted ? "Stopped." : signal.aborted ? `Stopped after ${CALL_LIMIT_MS / 1_000} seconds.` : error instanceof Error ? error.message : String(error);
      return inWords(`${why} ${began ? LOOK_FIRST : "Nothing happened."}`);
    }
  }

  async function onDesktop(call: DeviceCall & { id: string; key: string; stop: AbortSignal }): Promise<DesktopAnswer | DeviceRefusal> {
    const tool = DESKTOP_TOOLS.find((one) => one === call.tool);
    if (!tool) return { refused: "older-version" };
    if (!program) return { refused: await unavailable() ?? "unsupported" };
    const asked = programCall(tool, call.arguments);
    if ("refused" in asked) return inWords(asked.refused);
    return guarded(call, { real: asked.headed, stays: STAYS.includes(asked.name) }, async (use, signal) => {
      const desktop = use.desktop ??= openDesktopSession(program, { label: call.bot.name, accent: call.bot.color });
      try {
        return await desktop.call(asked, signal);
      } catch (error) {
        if (!signal.aborted && use.desktop === desktop) closeDesktop(use);
        throw error;
      }
    });
  }

  function runHere(call: z.infer<typeof deviceCall>, from: string): Promise<DesktopAnswer | DeviceRefusal> {
    const id = `${from}:${call.id}`;
    const stop = new AbortController();
    const answered = onDesktop({ ...call, id, key: `${from}:${call.chat}`, stop: stop.signal });
    running.set(id, { from, chat: call.chat, turn: call.turn, stop, answered });
    return answered.finally(() => running.delete(id));
  }

  function cancelHere(id: string, from: string): { running: boolean } {
    const call = running.get(`${from}:${id}`);
    call?.stop.abort();
    return { running: call !== undefined };
  }

  async function endTurnHere({ chat, turn }: DeviceTurn, from: string): Promise<void> {
    const calls = [...running.values()].filter((call) => call.from === from && call.chat === chat && call.turn === turn);
    for (const call of calls) call.stop.abort();
    await Promise.all(calls.map((call) => call.answered));
    if (uses.get(`${from}:${chat}`)?.turn === turn) endUse(`${from}:${chat}`);
  }

  link.handle(callRoute, (call, caller) => runHere(call, caller.id));
  link.handle(cancelRoute, async ({ id }, caller) => cancelHere(id, caller.id));
  link.handle(endTurnRoute, async (turn, caller) => {
    await endTurnHere(turn, caller.id);
    return {};
  });
  link.handle(viewRoute, viewHere);
  link.handle(allowRoute, async ({ bot, chat, answer: said }) => {
    permissions.allow(bot, chat, said);
    return {};
  });
  link.handle(changeRoute, async ({ bot, may }) => {
    permissions.change(bot, may);
    return viewHere();
  });

  const deviceAt = (deviceId: string) => link.devices().find((device) => device.id === deviceId);

  function neverReached(deviceId: string, { status }: DeviceLinkError): "offline" | "older-version" | null {
    if (status === 404 && deviceAt(deviceId)) return "older-version";
    return status === 503 ? "offline" : null;
  }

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
    async call(deviceId, call, signal) {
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
        const refused = neverReached(deviceId, error);
        return refused ? { refused } : inWords(`${error.message} ${error.status < 500 ? "Nothing happened there." : LOOK_FIRST}`);
      } finally {
        settled.abort();
        signal.removeEventListener("abort", cancel);
      }
    },
    async allow(deviceId, bot, chat, said) {
      if (deviceId === link.id) return permissions.allow(bot, chat, said);
      await link.call(deviceId, allowRoute, { bot, chat, answer: said });
    },
    async view(deviceId) {
      if (deviceId === link.id) return viewHere();
      try {
        return await link.call(deviceId, viewRoute, {});
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        const why = neverReached(deviceId, error) ?? (error.status === 504 ? "offline" : null);
        if (!why) throw error;
        return { unavailable: why, bots: [] };
      }
    },
    async change(deviceId, bot, may) {
      if (deviceId !== link.id) return link.call(deviceId, changeRoute, { bot, may });
      permissions.change(bot, may);
      return viewHere();
    },
    saveFile: deviceFiles({ link, dataDir, refused: (turn) => permissions.refusal(turn) !== null }),
    turnOver(deviceId, turn) {
      const over = deviceId === link.id ? endTurnHere(turn, link.id) : link.call(deviceId, endTurnRoute, turn);
      over.catch(inTheLog);
    },
  };
}
