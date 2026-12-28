import { useRef, type RefObject } from "react";
import { motion } from "motion/react";
import { Plus } from "@/icons";
import { TakoAvatar, type TakoAvatarHandle } from "@/components/atoms/Avatar";
import { Pressable } from "@/components/atoms/Pressable";
import { FADE, LIVELY, SETTLE } from "@/ambient/shared";
import { t } from "@/lib/i18n";
import { BOTS, DOCK_CELL, DOCK_TILE, faceOf, STAGE_H, STATUS_WORD, type Shown } from "./island-demo";

export function IslandDock({ shown, reduced, statusOf, focusIndex, absorbed, marks, onPoint, onRelease, onCheer, onDragOver, onDrop }: {
  shown: boolean;
  reduced: boolean;
  statusOf: (index: number) => Shown;
  focusIndex: number;
  absorbed: number | null;
  marks: RefObject<(TakoAvatarHandle | null)[]>;
  onPoint: (index: number) => void;
  onRelease: () => void;
  onCheer: (index: number) => void;
  onDragOver: (x: number, y: number) => void;
  onDrop: (index: number, x: number, y: number) => void;
}) {
  const dragged = useRef(false);
  const height = BOTS.length * DOCK_CELL + 44 + 16;
  const top = (STAGE_H - height) / 2 + 10;
  const ear = 14;
  return (
    <motion.div className="absolute right-0" style={{ top: top - ear, width: 58, height: height + 2 * ear }}
      initial={false}
      animate={shown ? { x: 0, opacity: 1 } : { x: reduced ? 0 : 70, opacity: 0 }}
      transition={{ x: SETTLE, opacity: FADE }}>
      <span aria-hidden className="absolute right-0 top-0 bg-[radial-gradient(circle_farthest-side_at_0_0,transparent_96%,#0c0c0c_100%)]" style={{ width: ear, height: ear }} />
      <span aria-hidden className="absolute bottom-0 right-0 bg-[radial-gradient(circle_farthest-side_at_0_100%,transparent_96%,#0c0c0c_100%)]" style={{ width: ear, height: ear }} />
      <ul aria-label={t("ambient.dock")} className="absolute inset-x-0 m-0 flex list-none flex-col items-center rounded-l-[20px] bg-[#0c0c0c] p-0 py-2" style={{ top: ear, height }}>
        {BOTS.map((bot, index) => (
          <li key={bot.id} className="grid place-items-center" style={{ height: DOCK_CELL, width: "100%" }}>
            <motion.span tabIndex={-1} className="relative block size-11 touch-none"
              initial={false}
              animate={shown ? { opacity: absorbed === index ? 0 : 1, scale: absorbed === index ? 0.6 : 1 } : { opacity: 0, scale: reduced ? 1 : 0.6 }}
              transition={{ opacity: FADE, scale: { ...LIVELY, delay: shown && absorbed === null ? (reduced ? 0 : 0.12 + index * 0.06) : 0 } }}
              whileHover={reduced ? undefined : { scale: 1.14 }}
              whileTap={reduced ? undefined : { scale: 0.92 }}
              drag
              dragSnapToOrigin
              dragElastic={0.5}
              dragMomentum={false}
              whileDrag={reduced ? { zIndex: 5 } : { scale: 1.25, zIndex: 5 }}
              onPointerEnter={() => onPoint(index)}
              onPointerLeave={onRelease}
              onFocus={() => onPoint(index)}
              onBlur={onRelease}
              onDragStart={() => { dragged.current = true; onPoint(index); }}
              onDrag={(event) => { const pointer = event as PointerEvent; onDragOver(pointer.clientX, pointer.clientY); }}
              onDragEnd={(event) => { const pointer = event as PointerEvent; onDrop(index, pointer.clientX, pointer.clientY); }}>
              <Pressable data-dock-bot={bot.id}
                aria-label={`${bot.name()}, ${t(STATUS_WORD[statusOf(index)])}`}
                aria-current={focusIndex === index ? "true" : undefined}
                className="grid size-full cursor-grab touch-none place-items-center rounded-window active:cursor-grabbing"
                onClick={() => {
                  if (dragged.current) { dragged.current = false; return; }
                  onCheer(index);
                }}>
                <TakoAvatar ref={(node) => { marks.current[index] = node; }} color={bot.color} size={DOCK_TILE}
                  state={faceOf(statusOf(index))} animated={!reduced} trackPointer={false} />
                {bot.status === "needs-you" && (
                  <span aria-hidden className="absolute left-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#116dd2] px-1 text-[10px] font-semibold leading-none text-white shadow-[0_0_0_2px_#0c0c0c]">1</span>
                )}
              </Pressable>
            </motion.span>
          </li>
        ))}
        <li aria-hidden className="mt-auto grid h-11 w-full place-items-center text-ink-tertiary"><Plus size={16} strokeWidth={2} /></li>
      </ul>
    </motion.div>
  );
}
