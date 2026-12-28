import { memo, type KeyboardEvent, type RefObject } from "react";
import { AnimatePresence, Reorder, motion, useDragControls } from "motion/react";
import { BareButton } from "@/components/atoms/BareButton";
import { SPRING } from "@/lib/motion-presets";
import { isBusy } from "../mood";
import { say, type AmbientLabels } from "../say";
import { dotOf, type News } from "../seen";
import { BotMark, FADE, FADE_OUT, LIVELY, SETTLE } from "../shared";
import type { AmbientBot } from "../types";

export interface MascotHandlers {
  open: (id: string) => void;
  point: (id: string) => void;
  focus: (id: string) => void;
  dragStart: () => void;
  dragEnd: () => void;
  press: () => void;
  move: (id: string, step: -1 | 1) => void;
}

export interface DockMascotProps {
  index: number;
  cheer: number;
  bot: AmbientBot;
  labels: AmbientLabels;
  tile: number;
  cell: number;
  live: boolean;
  reduced: boolean;
  showing: boolean;
  news: News;
  state: "celebrate" | "approving" | "idle" | undefined;
  handlers: RefObject<MascotHandlers>;
}

const DRAWN_OF_A_BOT = ["id", "name", "color", "look", "body", "face", "avatar", "status", "step", "asks", "quiet"] as const satisfies readonly (keyof AmbientBot)[];
const looksTheSame = ({ bot: wasBot, ...was }: DockMascotProps, { bot, ...next }: DockMascotProps) =>
  DRAWN_OF_A_BOT.every((field) => wasBot[field] === bot[field]) && (Object.keys(next) as (keyof typeof next)[]).every((prop) => was[prop] === next[prop]);

const STAGGER_S = 0.045;
const LAST_STAGGERED = 8;

export const DockMascot = memo(function DockMascot({ index, cheer, bot, labels, tile, cell, live, reduced, showing, news, state, handlers }: DockMascotProps) {
  const drag = useDragControls();
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    handlers.current.move(bot.id, event.key === "ArrowUp" ? -1 : 1);
  };
  const tick = bot.quiet ? null : news ?? (isBusy(bot.status) ? "busy" : null);
  const dot = dotOf(bot, news);
  const bubble = news === "ask" || news === "error" ? news : null;
  return (
    <Reorder.Item
      as="li"
      value={bot.id}
      className="amb-dock-cell"
      data-row={bot.id}
      style={{ height: cell }}
      onPointerEnter={() => handlers.current.point(bot.id)}
      dragListener={false}
      dragControls={drag}
      onDragStart={() => handlers.current.dragStart()}
      onDragEnd={() => handlers.current.dragEnd()}
      whileDrag={reduced ? undefined : { scale: 1.06 }}
      transition={SETTLE}
    >
      <BareButton
        className="amb-dock-bot"
        data-showing={showing || undefined}
        aria-label={`${say(labels, "open", { name: bot.name })}. ${bot.status === "idle" ? "" : `${say(labels, bot.status)}. `}${say(labels, "reorder")}`}
        aria-expanded={showing}
        onPointerDown={(event) => { handlers.current.press(); drag.start(event); }}
        onClick={() => handlers.current.open(bot.id)}
        onFocus={() => handlers.current.focus(bot.id)}
        onKeyDown={onKeyDown}
      >
        <span className="amb-lift">
          <motion.span
            className="amb-dock-mark"
            whileTap={reduced ? undefined : { scale: 0.96 }}
            initial={false}
            animate={{ x: live || reduced ? 0 : 12 }}
            transition={live && !reduced ? { ...SPRING.fade, delay: 0.06 + Math.min(index, LAST_STAGGERED) * STAGGER_S } : { duration: 0.1 }}
          >
            <BotMark bot={bot} size={tile} state={state} animated={live} awake={live} index={index} cheer={cheer} />
          </motion.span>
        </span>
        <AnimatePresence initial={false}>
          {bubble && (
            <motion.span
              key={bubble}
              className="amb-bubble"
              data-kind={bubble}
              aria-hidden
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1, transition: { opacity: FADE, scale: LIVELY } }}
              exit={{ opacity: 0, scale: reduced ? 1 : 0.6, transition: FADE_OUT }}
            >
              {bubble === "ask" ? Math.max(1, bot.asks) : "!"}
            </motion.span>
          )}
        </AnimatePresence>
        {dot && <span className="amb-state-dot" data-state={dot} aria-hidden />}
        {tick && <span className="amb-tick" data-kind={tick} aria-hidden />}
      </BareButton>
    </Reorder.Item>
  );
}, looksTheSame);
