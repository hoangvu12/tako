import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { TAKO_LINE, TAKO_VIEWBOX, surfaceInk } from "@/tako/draw";
import { createTako, stillTakoMarkup, takoReaction, type TakoBot } from "@/tako/engine";
import { stillSnapshot, takoMotion, type TakoSnapshot } from "@/tako/poses";
import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks";
import { EXPRESSION_STATES, type MarkGaze, type MarkPoke, type MarkReaction } from "./mascot-engine";
import { usePrefersReducedMotion } from "./mascot-clock";
import { onMascotCue } from "./mascot-events";

const useClientLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

const WATCH_MS = 1400;
const COMPOSER_GAZE = { x: 0.15, y: 0.75 };
const HAND_OVER_MS = 250;
const handedOver = new Map<string, { snapshot: TakoSnapshot; at: number }>();

function handOver(key: string | undefined, snapshot: TakoSnapshot | undefined) {
  if (key && snapshot) handedOver.set(key, { snapshot, at: performance.now() });
}

function handedOverTo(key: string | undefined): TakoSnapshot | undefined {
  const left = key ? handedOver.get(key) : undefined;
  return left && performance.now() - left.at < HAND_OVER_MS ? left.snapshot : undefined;
}

const POKE_REACTION: Record<MarkPoke, MarkReaction> = { spin: "spin", bounce: "hop", nod: "nod" };

export interface DuskMarkProps {
  look?: string | null;
  body?: string | null;
  colour: string;
  eyes?: string;
  state?: string;
  size?: number;
  animated?: boolean;
  /** A resting mark peeks with one eye while the pointer is on it. */
  emphasized?: boolean;
  /** Where the mark looks, -1..1 on each axis with y down; null looks about on its own. */
  gaze?: MarkGaze | null;
  /** Index into the older expression list, held until it changes. */
  expression?: number;
  label?: string | null;
  life?: boolean;
  thinkingDots?: boolean;
  /** The bot whose app moments (a message typed, a chat opened) this mark answers. */
  cueKey?: string;
  handOverKey?: string;
  className?: string;
  style?: CSSProperties;
}

export interface DuskMarkHandle {
  blink: () => void;
  spin: (durationMs?: number) => void;
  setExpression: (index: number) => void;
  /** No kind plays a random tap reaction. */
  poke: (kind?: MarkPoke) => void;
  react: (kind: MarkReaction) => void;
}

const expressionState = (index: number) => EXPRESSION_STATES[((index % EXPRESSION_STATES.length) + EXPRESSION_STATES.length) % EXPRESSION_STATES.length]!;

export const DuskMark = forwardRef<DuskMarkHandle, DuskMarkProps>(function DuskMark(
  { look, body, colour, eyes, state = "idle", size = 44, animated = true, emphasized = false, gaze = null, expression, label, life = true, thinkingDots = true, cueKey, handOverKey, className, style },
  ref,
) {
  const lookId = takoLookId(look), bodyId = takoBodyId(body);
  const svg = useRef<SVGSVGElement>(null);
  const bot = useRef<TakoBot | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const shown = held ?? (expression !== undefined ? expressionState(expression) : emphasized && state === "idle" ? "petted" : state);
  const reducedMotion = usePrefersReducedMotion();
  const awake = animated && !reducedMotion;
  const [woken, setWoken] = useState(() => awake || handedOverTo(handOverKey)?.moving === true);
  if (awake && !woken) setWoken(true);
  const live = woken && !reducedMotion;
  const paint = { ink: surfaceInk(colour), face: eyes || undefined, look: lookId, body: bodyId };
  const [firstFrame] = useState(() => ({ __html: stillTakoMarkup(shown, paint, gaze) }));
  const watching = useRef(false);
  const latest = useRef({ shown, paint, life, gaze, size, awake });
  latest.current = { shown, paint, life, gaze, size, awake };
  const stillOnScreen = useRef<TakoSnapshot | undefined>(undefined);
  const applyLook = () => bot.current?.look(watching.current ? COMPOSER_GAZE : latest.current.gaze);

  useClientLayoutEffect(() => {
    if (!live || !svg.current) return () => handOver(handOverKey, stillOnScreen.current);
    const p = latest.current;
    const made = createTako(svg.current, { state: p.shown, size: p.size, paint: p.paint, life: p.life, thinkingDots, resting: !p.awake, loopStartSeed: cueKey, carryOnFrom: handedOverTo(handOverKey) ?? stillOnScreen.current });
    bot.current = made;
    applyLook();
    return () => { handOver(handOverKey, made.snapshot()); made.destroy(); bot.current = null; };
  }, [live, thinkingDots]);

  useEffect(() => { if (!live) stillOnScreen.current = stillSnapshot(takoMotion(shown, false), gaze); });
  useEffect(() => { bot.current?.setState(shown); }, [shown]);
  useEffect(() => { bot.current?.setPaint(latest.current.paint); }, [colour, eyes, lookId, bodyId]);
  useEffect(() => { bot.current?.setLife(life); }, [life]);
  useEffect(() => { bot.current?.setSize(size); }, [size]);
  useEffect(() => { bot.current?.setResting(!awake); }, [awake]);
  useEffect(() => { applyLook(); }, [gaze?.x, gaze?.y, gaze === null]);

  useEffect(() => {
    if (!cueKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onMascotCue(cueKey, (cue) => {
      if (cue !== "watch") {
        const kind = takoReaction(cue);
        if (kind) bot.current?.react(kind);
        return;
      }
      clearTimeout(timer);
      watching.current = true;
      applyLook();
      timer = setTimeout(() => { watching.current = false; applyLook(); }, WATCH_MS);
    });
    return () => { off(); clearTimeout(timer); watching.current = false; };
  }, [cueKey]);

  useImperativeHandle(ref, () => ({
    blink: () => bot.current?.blink(),
    spin: () => bot.current?.react("spin"),
    setExpression: (index: number) => setHeld(expressionState(index)),
    poke: (kind?: MarkPoke) => (kind ? bot.current?.react(POKE_REACTION[kind]) : bot.current?.poke()),
    react: (kind: MarkReaction) => bot.current?.react(kind),
  }), []);

  return (
    <span
      data-dusk-mark=""
      data-look={lookId}
      data-body={bodyId}
      data-state={state}
      data-motion={takoMotion(shown, false)}
      data-colour={colour}
      data-eyes={eyes || TAKO_LINE}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={className}
      style={{ display: "inline-block", position: "relative", width: size, height: size, flexShrink: 0, ...style }}
      onDoubleClick={awake ? () => bot.current?.poke() : undefined}
    >
      <svg
        key={live ? "live" : "still"}
        ref={svg}
        aria-hidden="true"
        width={size}
        height={size}
        viewBox={TAKO_VIEWBOX}
        overflow="visible"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
        dangerouslySetInnerHTML={live ? firstFrame : { __html: stillTakoMarkup(shown, paint, gaze) }}
      />
    </span>
  );
});
