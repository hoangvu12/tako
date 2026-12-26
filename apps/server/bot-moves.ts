import type { BotMovedTo } from "../../packages/shared/wire.ts";
import type { RoutineManager } from "./routines.ts";
import type { BotRecord } from "./store.ts";
import type { WaitManager } from "./waits.ts";
import type { WebhookManager } from "./webhooks.ts";

export interface BotMovesDeps {
  store: { bot(id: string): BotRecord | null | undefined; patchBot(id: string, patch: Partial<BotRecord>): BotRecord | null };
  routines(): Pick<RoutineManager, "listRoutines" | "update"> | null;
  webhooks(): Pick<WebhookManager, "list" | "update"> | null;
  waits(): Pick<WaitManager, "all" | "cancel"> | null;
  busy(botId: string): boolean;
  takoMoves?: true;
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

export function createBotMoves(deps: BotMovesDeps) {
  const now = deps.now ?? Date.now;
  const automations = (botId: string) => [
    ...(deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === botId).map((routine) => ({ key: `routine:${routine.id}`, on: routine.enabled })),
    ...(deps.webhooks()?.list() ?? []).filter((hook) => hook.botId === botId).map((hook) => ({ key: `webhook:${hook.id}`, on: hook.enabled })),
  ];
  async function switchTo(key: string, on: boolean): Promise<void> {
    const [kind, id] = key.split(":") as [string, string];
    if (kind === "routine" && on) switchRoutineOn(deps.routines(), id);
    else if (kind === "routine") deps.routines()?.update(id, { enabled: false });
    else if (kind === "webhook") deps.webhooks()?.update(id, { enabled: on });
  }
  const cancelWaits = (botId: string) => {
    const waits = deps.waits();
    for (const wait of waits?.all() ?? []) if (wait.botId === botId) waits!.cancel(wait.id, botId);
  };

  return {
    async hold(botId: string, team: Team): Promise<{ movedTo: Held } | { busy: string } | { refused: string }> {
      const bot = deps.store.bot(botId);
      if (!bot) return { refused: "This bot is no longer here." };
      if (bot.defaultBot && !deps.takoMoves) return { refused: `${bot.name} stays here: everyone on a team gets their own.` };
      const held = bot.movedTo;
      if (held?.state === "moved") return held.team.id === team.id ? { movedTo: held } : { refused: botMoveRefusal(bot)! };
      if (held && held.team.id !== team.id) return { refused: botMoveRefusal(bot)! };
      if (!held && deps.busy(botId)) return { busy: bot.name };
      const off = held?.held ?? [];
      let movedTo: Held = { team, state: "moving", at: held?.at ?? now(), held: off };
      deps.store.patchBot(botId, { movedTo });
      for (const automation of automations(botId)) {
        if (!automation.on) continue;
        if (!off.includes(automation.key)) off.push(automation.key);
        movedTo = { ...movedTo, held: [...off] };
        deps.store.patchBot(botId, { movedTo });
        await switchTo(automation.key, false);
      }
      cancelWaits(botId);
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
