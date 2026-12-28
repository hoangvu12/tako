import { t } from "@/lib/i18n";
import type { DmPlace } from "@/lib/event-of";
import { betweenBots } from "../../../../packages/shared/wire";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";
import { reduceRightSide } from "./right-side";
import type { AppState } from "./store";

export interface OpenedDm { botId: string; withBotId: string; at?: DmPlace; openRequestId: number }

export type DmAction =
  | { type: "openDm"; botId: string; withBotId: string; at?: DmPlace }
  | { type: "closeDm" };

type Bots = AppState["bots"];

export function dmOfThread(bots: Bots, threadId: string): { botId: string; withBotId: string } | null {
  for (const bot of bots) {
    const task = bot.tasks?.find((one) => one.threadId === threadId);
    if (task) return task.openedBy && betweenBots(task) ? { botId: bot.id, withBotId: task.openedBy.botId } : null;
  }
  return null;
}

function nameIn(bots: Bots, botId: string): string {
  const known = bots.find((bot) => bot.id === botId)?.name;
  if (known) return known;
  for (const bot of bots) for (const task of bot.tasks ?? []) if (task.openedBy?.botId === botId) return task.openedBy.name;
  return "";
}

export function dmTab(bots: Bots, one: string, other: string): TabOf<"dm"> {
  const [botId, withBotId] = [one, other].sort() as [string, string];
  return { kind: "dm", botId, withBotId, name: t("dm.title", { a: nameIn(bots, botId), b: nameIn(bots, withBotId) }) };
}

export function reduceDm(state: AppState, action: DmAction): AppState {
  if (action.type === "closeDm") return state.dm ? { ...state, dm: null } : state;
  const dm = { botId: action.botId, withBotId: action.withBotId, ...(action.at ? { at: action.at } : {}), openRequestId: (state.dm?.openRequestId ?? 0) + 1 };
  const rightSide = state.rightSide && reduceRightSide(state.rightSide, { type: "openTab", tab: dmTab(state.bots, action.botId, action.withBotId) }, state.selectedId);
  return { ...state, dm, rightSide };
}
