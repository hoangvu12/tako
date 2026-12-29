import type { BotMovedTo } from "../../packages/shared/wire.ts";
import type { RoutineManager } from "./routines.ts";
import type { BotRecord } from "./store.ts";
import type { WebhookManager } from "./webhooks.ts";

export interface Switches {
  routines(): Pick<RoutineManager, "listRoutines" | "update"> | null;
  webhooks(): Pick<WebhookManager, "list" | "update"> | null;
}

export interface BotMovesDeps extends Switches {
  store: { bot(id: string): BotRecord | null | undefined; patchBot(id: string, patch: Partial<BotRecord>): BotRecord | null };
  busy(botId: string): boolean;
  now?: () => number;
}

type Team = BotMovedTo["team"];
type Held = NonNullable<BotRecord["movedTo"]>;

export function botMoveRefusal(bot: Pick<BotRecord, "name" | "movedTo"> | null | undefined): string | null {
  const moved = bot?.movedTo;
  if (!moved) return null;
  return moved.state === "moved" ? `${bot!.name} lives in ${moved.team.name} now.` : `${bot!.name} is moving to ${moved.team.name}. It's ready there in a moment.`;
}

export function assertBotHere(bot: Pick<BotRecord, "name" | "movedTo"> | null | undefined): void {
  const said = botMoveRefusal(bot);
  if (said) throw Object.assign(new Error(said), { status: 409, code: "moved" });
}

export const runsOn = (bot: Pick<BotRecord, "movedTo">, deviceId: string): boolean =>
  bot.movedTo?.state !== "moved" && bot.movedTo?.team.id !== deviceId;

const SOON_MS = 5_000;

export function switchRoutineOn(routines: Pick<RoutineManager, "listRoutines" | "update"> | null, id: string): boolean {
  const routine = routines?.listRoutines().find((held) => held.id === id);
  if (!routine || routine.enabled) return false;
  const { schedule } = routine;
  const cameDueDuringTheMove = schedule.type === "once" && schedule.at <= Date.now();
  routines!.update(id, { enabled: true, ...(cameDueDuringTheMove ? { schedule: { ...schedule, at: Date.now() + SOON_MS } } : {}) });
  return true;
}

export const automationsOf = (switches: Switches, botId: string) => [
  ...(switches.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === botId).map((routine) => ({ key: `routine:${routine.id}`, on: routine.enabled })),
  ...(switches.webhooks()?.list() ?? []).filter((hook) => hook.botId === botId).map((hook) => ({ key: `webhook:${hook.id}`, on: hook.enabled })),
];

export function switchAutomation(switches: Switches, key: string, enabled: boolean): void {
  const [kind, id] = key.split(":") as [string, string];
  if (kind === "routine") switches.routines()?.update(id, { enabled });
  else if (kind === "webhook") switches.webhooks()?.update(id, { enabled });
}

export function createBotMoves(deps: BotMovesDeps) {
  const now = deps.now ?? Date.now;
  async function switchTo(key: string, on: boolean): Promise<void> {
    if (on && key.startsWith("routine:")) switchRoutineOn(deps.routines(), key.slice("routine:".length));
    else switchAutomation(deps, key, on);
  }

  return {
    async hold(botId: string, team: Team): Promise<{ movedTo: Held } | { busy: string } | { refused: string }> {
      const bot = deps.store.bot(botId);
      if (!bot) return { refused: "This bot is no longer here." };
      const held = bot.movedTo;
      if (held?.state === "moved") return held.team.id === team.id ? { movedTo: held } : { refused: botMoveRefusal(bot)! };
      if (held && held.team.id !== team.id) return { refused: botMoveRefusal(bot)! };
      if (!held && deps.busy(botId)) return { busy: bot.name };
      const off = held?.held ?? [];
      let movedTo: Held = { team, state: "moving", at: held?.at ?? now(), held: off };
      deps.store.patchBot(botId, { movedTo });
      for (const automation of automationsOf(deps, botId)) {
        if (!automation.on) continue;
        if (!off.includes(automation.key)) off.push(automation.key);
        movedTo = { ...movedTo, held: [...off] };
        deps.store.patchBot(botId, { movedTo });
        await switchTo(automation.key, false);
      }
      return { movedTo };
    },
    async release(botId: string): Promise<{ released: true } | { refused: string }> {
      const bot = deps.store.bot(botId);
      const held = bot?.movedTo;
      if (!bot || !held) return { released: true };
      if (held.state === "moved") return { refused: botMoveRefusal(bot)! };
      for (const key of held.held ?? []) await switchTo(key, true);
      deps.store.patchBot(botId, { movedTo: undefined });
      return { released: true };
    },
  };
}
