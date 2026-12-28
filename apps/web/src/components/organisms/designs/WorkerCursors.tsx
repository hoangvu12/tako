import { useMemo } from "react";
import { cn } from "@/lib/cn";
import { threadParent } from "@/lib/child-threads";
import { t } from "@/lib/i18n";
import type { TakoColor } from "@/lib/mascot";
import { grokFills, type GrokFill } from "@/lib/user-bubble-tone";
import { useStore, type Bot } from "@/state/store";
import type { Point, SeenPart } from "../../../../../../packages/shared/design-drawing/parts";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { partWithId } from "./hit";
import type { LiveDesign } from "./live-design";
import { partUnderCursor, type PlayedPart } from "./playback";
import type { DesignRenderer, DesignView } from "./renderer";
import { useNow } from "./use-played-design";

const RESTS_MS = 20_000;
const GLIDES = "transition-[translate,opacity] duration-[450ms] ease-(--tako-ease-drawer)";
const NAME_BESIDE_ARROW = 17;
const EDGE_GAP = 8;
const HELPER_COLORS: TakoColor[] = ["coral", "orange", "yellow", "green", "teal", "cyan", "blue", "purple", "pink"];
const HELPER_STEPS = [3, 6, 5, 2, 7, 4, 1, 8];

interface Worker {
  name: string;
  fill: GrokFill;
}

function teamOf(bots: readonly Bot[], botId: string, workers: readonly string[]): Map<string, Worker> {
  let helpers = 0;
  return new Map(workers.flatMap((threadId) => {
    const bot = bots.find((one) => one.threadId === threadId || one.tasks?.some((task) => task.threadId === threadId)) ?? bots.find((one) => one.id === botId);
    if (!bot) return [];
    const task = bot.tasks?.find((one) => one.threadId === threadId);
    const isHelper = task && threadParent(task)?.botId === bot.id;
    if (!isHelper) return [[threadId, { name: bot.name, fill: grokFills(bot.color) }] as const];
    const color = HELPER_COLORS[(Math.max(0, HELPER_COLORS.indexOf(bot.color)) + HELPER_STEPS[helpers % HELPER_STEPS.length]!) % HELPER_COLORS.length]!;
    return [[threadId, { name: t("design.cursor.helper", { number: ++helpers }), fill: grokFills(color) }] as const];
  }));
}

export function WorkerCursors({ live: { play, workers, isAtWork }, now, view, renderer, withNames = false }: { live: LiveDesign; now: number; view: DesignView; renderer: DesignRenderer; withNames?: boolean }) {
  const { state } = useStore();
  const reduced = useMotionReduced();
  const botId = play?.design.botId ?? "";
  const team = useMemo(() => teamOf(state.bots, botId, workers), [state.bots, botId, workers]);
  const at = Math.max(now, useNow(workers.length ? 1000 : null));
  const design = play?.design;
  const spotOf = useMemo(() => {
    const seen = new Map<string, SeenPart>();
    return ({ id, screen }: PlayedPart) => {
      if (!seen.has(screen)) seen.set(screen, renderer.parts(design!, screen));
      const root = seen.get(screen)!, [start, end, , foot] = (partWithId(id, root) ?? root).cornersOnCanvas as [Point, Point, Point, Point];
      const [low, , high] = root.cornersOnCanvas as [Point, Point, Point, Point];
      const x = start.x + (end.x - start.x) * 0.62 + (foot.x - start.x) * 0.6, y = start.y + (end.y - start.y) * 0.62 + (foot.y - start.y) * 0.6;
      return { x: Math.min(high.x, Math.max(low.x, x)), y: Math.min(high.y, Math.max(low.y, y)) };
    };
  }, [design, renderer]);
  return (
    <span aria-hidden="true" className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${-view.x * view.zoom}px, ${-view.y * view.zoom}px) scale(${view.zoom})` }}>
      {[...team].map(([worker, { name, fill }]) => {
        const part = play && partUnderCursor(play, worker, at);
        if (!part) return null;
        const { x, y } = spotOf(part);
        const isShown = at < part.at || (isAtWork && at - part.at < RESTS_MS);
        return (
          <span
            key={worker}
            data-worker-cursor={isShown ? "shown" : "gone"}
            className={cn("absolute left-0 top-0 origin-top-left", !reduced && GLIDES, !isShown && "opacity-0")}
            style={{ translate: `${x}px ${y}px`, scale: String(1 / view.zoom) }}
          >
            <span className="flex animate-fade-in drop-shadow-sm">
              <svg width="20" height="22" viewBox="0 0 20 22" className="shrink-0">
                <path d="M2 2 17 10 10 12 7 19Z" fill={fill.bubble} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              {withNames && (
                <span
                  dir="auto"
                  data-worker-name
                  style={{ background: fill.bubble, color: fill.ink, translate: `clamp(-100%, calc(100cqw - ${(x - view.x) * view.zoom + NAME_BESIDE_ARROW + EDGE_GAP}px - 100%), 0px)` }}
                  className={cn("-ml-[3px] mt-4 max-w-40 truncate rounded-[4px_14px_14px_14px] px-2.5 py-[3px] text-[13px] font-medium leading-[18px]", !reduced && GLIDES)}
                >
                  {name}
                </span>
              )}
            </span>
          </span>
        );
      })}
    </span>
  );
}
