import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { botListOf, stepBot, type BotMove } from "@/lib/sidebar-bot-drop";
import { useStoreRef } from "@/state/store-ref";
import { moveBotsToSection, saveBotOrder, useMayMoveBots } from "./bot-sections";
import { createBotLift, type ArrangedBots } from "./sidebar-bot-lift";

export type BotRowDrag = Pick<ReturnType<typeof createBotLift>, "row"> & { step(botId: string, direction: -1 | 1): void };

export function botRowDropClass(lifted: boolean | undefined): string {
  return cn(lifted && "relative z-20 rounded-[12px] bg-composer shadow-(--shadow-popover)");
}

export function useSidebarBotDrag({ enabled, lists, ranks = null, announce }: Omit<ArrangedBots, "ranks"> & { ranks?: ArrangedBots["ranks"]; announce?: (text: string) => void }) {
  const store = useStoreRef();
  const movable = useMayMoveBots() && enabled;
  const [lifted, setLifted] = useState<string | null>(null);
  const [into, setInto] = useState<string | null>(null);
  const latest = useRef({ store, announce, arranged: { enabled: movable, lists, ranks } });
  useLayoutEffect(() => { latest.current = { store, announce, arranged: { enabled: movable, lists, ranks } }; });

  const [{ stop, drag }] = useState(() => {
    const move = (botId: string, to: BotMove) => {
      const { store: { dispatch, state }, announce, arranged: { lists, ranks } } = latest.current;
      const { bots } = state();
      if (botListOf(lists, botId) !== to.section) moveBotsToSection(dispatch, [botId], to.section);
      if (!ranks) saveBotOrder(dispatch, bots, to.order);
      const name = bots.find((bot) => bot.id === botId)?.name ?? "";
      announce?.(t("sidebar.section.moved", { name, position: to.order.indexOf(botId) + 1, count: to.order.length }));
    };
    const lift = createBotLift({ arranged: () => latest.current.arranged, move, showLifted: setLifted, showInto: setInto });
    const drag: BotRowDrag = {
      row: lift.row,
      step: (botId, direction) => {
        const { enabled, lists, ranks } = latest.current.arranged;
        const to = enabled && !ranks ? stepBot(lists, botId, direction) : null;
        if (!to) return;
        move(botId, to);
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-sidebar-bot-row="${CSS.escape(botId)}"]`)?.focus());
      },
    };
    return { stop: lift.stop, drag };
  });
  useEffect(() => (movable ? stop : undefined), [movable, stop]);

  const isListed = (botId: string) => movable && botListOf(lists, botId) !== undefined;
  const shownLifted = lifted !== null && isListed(lifted) ? lifted : null;
  return { drag, movable, isListed, lifted: shownLifted, into: shownLifted === null ? null : into };
}
