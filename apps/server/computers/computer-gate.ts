import type { ComputerAnswer, ComputerMay, ComputerQuestion } from "../../../packages/shared/computer-use.ts";
import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { SAID_NO, whyNotUsed, type ComputerYes, type DeviceControl } from "./device-computers.ts";

export interface GatedTurn { botId: string; threadId: string; generation: string }
export const OUTSIDE_A_TURN = "outside a turn";

export interface ComputerGateDeps {
  control: Pick<DeviceControl, "entry" | "allow" | "view">;
  nameOf(deviceId: string): string;
  mode(turn: GatedTurn): TurnMode;
  ask(turn: GatedTurn, computer: ComputerQuestion): Promise<ComputerAnswer>;
}

export function createComputerGate(deps: ComputerGateDeps) {
  const asking = new Map<string, Promise<ComputerAnswer>>();
  const saidNoInTurn = new Map<string, string>();
  const yesNotThereYet = new Map<string, Exclude<ComputerAnswer, "deny">>();
  const untilNever = new Map<string, AbortController>();
  const keyOf = (threadId: string, deviceId: string) => `${threadId} ${deviceId}`;

  async function never(deviceId: string): Promise<string | null> {
    return (await deps.control.view(deviceId)).may === "never" ? whyNotUsed("never", deps.nameOf(deviceId)) : null;
  }

  async function answer(turn: GatedTurn, computer: ComputerQuestion): Promise<ComputerYes> {
    if (deps.mode(turn) === "full") return { onlyTurn: turn.generation };
    const key = keyOf(turn.threadId, computer.deviceId), given = yesNotThereYet.get(key);
    if (given) return given;
    if (turn.generation !== OUTSIDE_A_TURN && saidNoInTurn.get(key) === turn.generation) return "deny";
    const waiting = asking.get(key) ?? deps.ask(turn, computer).finally(() => asking.delete(key));
    asking.set(key, waiting);
    const said = await waiting;
    if (said === "deny") saidNoInTurn.set(key, turn.generation);
    else saidNoInTurn.delete(key);
    return said;
  }

  async function allow(deviceId: string, botId: string, threadId: string, said: Exclude<ComputerYes, "deny">): Promise<void> {
    const key = keyOf(threadId, deviceId);
    if (typeof said === "string") yesNotThereYet.set(key, said);
    await deps.control.allow(deviceId, botId, threadId, said);
    yesNotThereYet.delete(key);
  }

  return {
    answer,
    allow,
    never,
    untilNever(deviceId: string): AbortSignal {
      const open = untilNever.get(deviceId) ?? new AbortController();
      untilNever.set(deviceId, open);
      return open.signal;
    },
    choiceChanged(deviceId: string, may: ComputerMay): void {
      for (const key of yesNotThereYet.keys()) if (key.endsWith(` ${deviceId}`)) yesNotThereYet.delete(key);
      if (may !== "never") return;
      untilNever.get(deviceId)?.abort();
      untilNever.delete(deviceId);
    },
    async mayEnterUnasked(turn: GatedTurn, deviceId: string): Promise<boolean> {
      const entry = await deps.control.entry(deviceId, { bot: turn.botId, chat: turn.threadId, turn: turn.generation }).catch((error: unknown) => {
        if (error instanceof DeviceLinkError) return "never" as const;
        throw error;
      });
      if (entry !== "ask") return entry === null;
      return deps.mode(turn) === "full" || yesNotThereYet.has(keyOf(turn.threadId, deviceId)) || (await deps.control.view(deviceId)).may === "always";
    },
    async enter(turn: GatedTurn, deviceId: string): Promise<string | null> {
      const computer = { deviceId, name: deps.nameOf(deviceId) };
      const entry = await deps.control.entry(deviceId, { bot: turn.botId, chat: turn.threadId, turn: turn.generation });
      if (entry === null) return null;
      if (entry === "never") return whyNotUsed("never", computer.name);
      const said = await answer(turn, computer);
      if (said === "deny") return await never(deviceId) ?? SAID_NO;
      await allow(deviceId, turn.botId, turn.threadId, said);
      return never(deviceId);
    },
  };
}
