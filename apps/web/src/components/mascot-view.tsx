import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import type { Poke } from "@/tako/animator";
import { markState } from "@/tako/director";
import { SMALL_SLOT_PX, TAKO_LINE, TAKO_VIEWBOX, smallSlotGrowth, surfaceInk } from "@/tako/draw";
import { holdTako, stillTakoMarkup, takoSourceId, type TakoHold } from "@/tako/engine";
import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks";
import { EXPRESSION_STATES, type MarkGaze, type MarkPoke, type MarkReaction } from "./mascot-engine";
import { usePrefersReducedMotion } from "./mascot-clock";
import { onMascotCue } from "./mascot-events";

const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

const WATCH_MS = 1400;
const COMPOSER_GAZE = { x: 0.15, y: 0.75 };
const POKES: Poke[] = ["spin", "bounce", "nod"];
const POKE_OF: Record<Exclude<MarkReaction, "tap">, Poke> = {
  hop: "bounce", greet: "nod", startle: "bounce", cheer: "spin", nod: "nod", spin: "spin", wiggle: "nod", lookAround: "nod", open: "bounce",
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
  /** The pointer is on the mark or its row. */
  emphasized?: boolean;
  /** A resting mark blinks or glances about now and then. */
  idleBeats?: boolean;
  /** The bot this mark shows. Every mark of one bot moves as one, and answers its app moments (a message typed). */
  cueKey?: string;
  className?: string;
  style?: CSSProperties;
}

export interface DuskMarkHandle {
  blink: () => void;
  spin: () => void;
  setExpression: (index: number) => void;
  /** No kind plays a random tap reaction. */
  poke: (kind?: MarkPoke) => void;
  react: (kind: MarkReaction) => void;
}

const expressionState = (index: number) => EXPRESSION_STATES[((index % EXPRESSION_STATES.length) + EXPRESSION_STATES.length) % EXPRESSION_STATES.length]!;

export const DuskMark = forwardRef<DuskMarkHandle, DuskMarkProps>(function DuskMark(
  { look, body, colour, eyes, state = "idle", size = 44, animated = true, gaze = null, expression, label, emphasized = false, idleBeats = false, cueKey, className, style },
  ref,
) {
  const lookId = takoLookId(look), bodyId = takoBodyId(body);
  const hold = useRef<TakoHold | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  const shown = markState(held ?? (expression !== undefined ? expressionState(expression) : state));
  const reducedMotion = usePrefersReducedMotion();
  const awake = animated && !reducedMotion;
  const [woken, setWoken] = useState(awake);
  if (awake && !woken) setWoken(true);
  const live = woken && !reducedMotion;
  const paint = { ink: surfaceInk(colour), face: eyes || undefined, look: lookId, body: bodyId };
  const own = useId();
  const key = `${cueKey ? `bot:${cueKey}` : `own:${own}`}|${paint.ink}|${paint.face ?? ""}|${lookId}|${bodyId}`;
  const moving = awake ? shown : "idle";
  const watching = useRef(false);
  const latest = useRef({ moving, paint, gaze, emphasized });
  latest.current = { moving, paint, gaze, emphasized };
  const applyGaze = () => {
    const to = watching.current ? COMPOSER_GAZE : latest.current.gaze;
    hold.current?.setGaze(to ? [to.x, -to.y] : null);
  };

  useClientLayoutEffect(() => {
    if (!live) return;
    const p = latest.current;
    const made = holdTako(key, { state: p.moving, paint: p.paint, small: cueKey !== undefined || size < SMALL_SLOT_PX, onlySurface: cueKey ? undefined : svg.current ?? undefined, idleBeats });
    hold.current = made;
    made.setEmphasis(p.emphasized);
    applyGaze();
    return () => {
      if (latest.current.emphasized) made.setEmphasis(false);
      if (latest.current.gaze) made.setGaze(null);
      made.release();
      hold.current = null;
    };
  }, [live, key]);

  useEffect(() => { hold.current?.setState(moving); }, [moving]);
  useEffect(() => { hold.current?.setEmphasis(emphasized); }, [emphasized]);
  useEffect(() => { applyGaze(); }, [gaze?.x, gaze?.y, gaze === null]);

  useEffect(() => {
    if (!cueKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onMascotCue(cueKey, (cue) => {
      if (cue !== "watch") return;
      clearTimeout(timer);
      watching.current = true;
      applyGaze();
      timer = setTimeout(() => { watching.current = false; applyGaze(); }, WATCH_MS);
    });
    return () => { off(); clearTimeout(timer); watching.current = false; };
  }, [cueKey]);

  const poke = (kind?: MarkPoke) => hold.current?.poke(kind ?? POKES[Math.floor(Math.random() * POKES.length)]!);
  useImperativeHandle(ref, () => ({
    blink: () => hold.current?.blink(),
    spin: () => hold.current?.poke("spin"),
    setExpression: (index: number) => setHeld(expressionState(index)),
    poke,
    react: (kind: MarkReaction) => poke(kind === "tap" ? undefined : POKE_OF[kind]),
  }), []);

  const grown = size <= SMALL_SLOT_PX ? smallSlotGrowth(bodyId) : 1;
  const picture = live ? `<use href="#${takoSourceId(key)}"/>` : stillTakoMarkup(shown, paint);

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
      onDoubleClick={awake ? () => poke() : undefined}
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
