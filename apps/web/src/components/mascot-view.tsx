import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { markMoves, markState } from "@/tako/director";
import { SMALL_SLOT_PX, TAKO_LINE, TAKO_VIEWBOX, smallSlotGrowth, surfaceInk } from "@/tako/draw";
import { holdTako, stillTakoMarkup, takoSourceId, type TakoHold } from "@/tako/engine";
import type { MoveName } from "@/tako/moves";
import { roomAround } from "@/tako/room";
import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks";
import { EXPRESSION_STATES, type MarkGaze, type MarkPoke, type MarkReaction } from "./mascot-engine";
import { usePrefersReducedMotion } from "./mascot-clock";
import { onMascotCue } from "./mascot-events";

const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

const WATCH_MS = 1400;
const VIEW_UNITS = 84;
const COMPOSER_GAZE = { x: 0.15, y: 0.75 };
const POKED: Record<MarkPoke, MoveName> = { spin: "jump-flip", bounce: "fast-bounce", nod: "head-bob" };
const REACTION: Record<MarkReaction, MoveName> = {
  hop: "hop", greet: "head-bob", startle: "fast-bounce", cheer: "jump-flip", nod: "head-bob", spin: "jump-flip", wiggle: "jelly", lookAround: "looks-behind", open: "fast-bounce", tap: "fast-bounce",
};

export interface DuskMarkProps {
  look?: string | null;
  body?: string | null;
  colour: string;
  eyes?: string;
  state?: string;
  size?: number;
  animated?: boolean;
  /** Where the mark looks, -1..1 on each axis with y down; null looks about on its own. */
  gaze?: MarkGaze | null;
  /** Index into the older expression list, held until it changes. */
  expression?: number;
  label?: string | null;
  hovered?: boolean;
  idleBeats?: boolean;
  botId?: string;
  className?: string;
  style?: CSSProperties;
}

export interface DuskMarkHandle {
  blink: () => void;
  spin: () => void;
  setExpression: (index: number) => void;
  /** No kind plays the tap reaction. */
  poke: (kind?: MarkPoke) => void;
  react: (kind: MarkReaction) => void;
}

const expressionState = (index: number) => EXPRESSION_STATES[((index % EXPRESSION_STATES.length) + EXPRESSION_STATES.length) % EXPRESSION_STATES.length]!;

export const DuskMark = forwardRef<DuskMarkHandle, DuskMarkProps>(function DuskMark(
  { look, body, colour, eyes, state = "idle", size = 44, animated = true, gaze = null, expression, label, hovered = false, idleBeats = false, botId, className, style },
  ref,
) {
  const lookId = takoLookId(look), bodyId = takoBodyId(body);
  const hold = useRef<TakoHold | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  const shown = markState(held ?? (expression !== undefined ? expressionState(expression) : state));
  const reducedMotion = usePrefersReducedMotion();
  const [woken, setWoken] = useState(animated || idleBeats);
  if ((animated || idleBeats) && !woken) setWoken(true);
  const live = woken && !reducedMotion;
  const paint = { ink: surfaceInk(colour), face: eyes || undefined, look: lookId, body: bodyId };
  const own = useId();
  const who = botId ? `bot:${botId}` : `own:${own}`;
  const source = takoSourceId(who);
  const moving = animated || !markMoves(shown) ? shown : "idle";
  const watching = useRef(false);
  const grown = size <= SMALL_SLOT_PX ? smallSlotGrowth(bodyId) : 1;
  const latest = useRef({ moving, paint, gaze, hovered, idleBeats, size, grown });
  latest.current = { moving, paint, gaze, hovered, idleBeats, size, grown };
  const applyGaze = () => {
    const to = watching.current ? COMPOSER_GAZE : latest.current.gaze;
    hold.current?.setGaze(to ? [to.x, -to.y] : null);
  };

  useClientLayoutEffect(() => {
    if (!live) return;
    const p = latest.current;
    const surface = svg.current;
    const made = holdTako(who, {
      state: p.moving, paint: p.paint, surface: surface ?? undefined,
      room: surface ? () => roomAround(surface, VIEW_UNITS / (latest.current.size * latest.current.grown)) : undefined,
    });
    hold.current = made;
    made.setHovered(p.hovered);
    made.setIdleBeats(latest.current.idleBeats);
    applyGaze();
    return () => {
      made.release();
      hold.current = null;
      watching.current = false;
    };
  }, [live, who]);

  useEffect(() => { hold.current?.setState(moving); }, [moving]);
  useEffect(() => { hold.current?.setPaint(paint); }, [paint.ink, paint.face, lookId, bodyId]);
  useEffect(() => { hold.current?.setHovered(hovered); }, [hovered]);
  useEffect(() => { hold.current?.setIdleBeats(idleBeats); }, [idleBeats]);
  useEffect(() => { applyGaze(); }, [gaze?.x, gaze?.y, gaze === null]);

  useEffect(() => {
    if (!botId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onMascotCue(botId, (cue) => {
      if (cue !== "watch") return;
      clearTimeout(timer);
      watching.current = true;
      applyGaze();
      timer = setTimeout(() => { watching.current = false; applyGaze(); }, WATCH_MS);
    });
    return () => { off(); clearTimeout(timer); watching.current = false; applyGaze(); };
  }, [botId]);

  const poke = (kind?: MarkPoke) => hold.current?.play(kind ? POKED[kind] : REACTION.tap);
  useImperativeHandle(ref, () => ({
    blink: () => hold.current?.blink(),
    spin: () => hold.current?.play(POKED.spin),
    setExpression: (index: number) => setHeld(expressionState(index)),
    poke,
    react: (kind: MarkReaction) => hold.current?.play(REACTION[kind]),
  }), []);

  const picture = live ? `<use href="#${source}"/>` : stillTakoMarkup(shown, paint, `tako-still-${own.replace(/[^\w-]/g, "")}`, hovered);

  return (
    <span
      data-dusk-mark=""
      data-look={lookId}
      data-body={bodyId}
      data-state={state}
      data-colour={colour}
      data-eyes={eyes || TAKO_LINE}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={className}
      style={{ display: "inline-block", position: "relative", width: size, height: size, flexShrink: 0, ...style }}
      onDoubleClick={animated ? () => poke() : undefined}
    >
      <svg
        ref={svg}
        aria-hidden="true"
        width={size}
        height={size}
        viewBox={TAKO_VIEWBOX}
        overflow="visible"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
        dangerouslySetInnerHTML={{ __html: grown === 1 ? picture : `<g transform="scale(${grown})">${picture}</g>` }}
      />
    </span>
  );
});
