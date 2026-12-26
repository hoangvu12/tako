import { isMotionValue, motion, useIsPresent, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { dialogMotion } from "@/lib/motion-presets";


export function useMotionReduced(): boolean {
  const system = useReducedMotion();
  return Boolean(system) || (typeof document !== "undefined" && document.documentElement?.dataset?.reducedMotion === "true");
}

const MOTION_PROPS = ["initial", "animate", "exit", "transition", "variants", "custom", "whileTap", "whileHover", "onAnimationComplete"] as const;

/** motion measures and listens on a real window; rendered to a string there is none, so the element draws at rest. */
const live = () => typeof window !== "undefined" && typeof window.addEventListener === "function";

function rest<P extends object>(props: P): P {
  const plain = { ...props } as Record<string, unknown>;
  for (const key of MOTION_PROPS) delete plain[key];
  return plain as P;
}

export function MotionDiv(props: HTMLMotionProps<"div">) {
  return live() ? <motion.div {...props} /> : <div {...(rest(props) as React.HTMLAttributes<HTMLDivElement>)} />;
}

export function MotionSpan(props: HTMLMotionProps<"span">) {
  if (live()) return <motion.span {...props} />;
  const plain = rest(props) as React.HTMLAttributes<HTMLSpanElement> & { style?: Record<string, unknown> };
  const style = plain.style ? Object.fromEntries(Object.entries(plain.style).map(([key, value]) => [key, isMotionValue(value) ? value.get() : value])) : undefined;
  return <span {...plain} style={style as React.CSSProperties} />;
}

export function SheetMotion(props: HTMLMotionProps<"div">) {
  return <MotionDiv initial={false} {...props} />;
}

export const ScrimMotion = SheetMotion;

export function useDialogMotion() {
  const motion = dialogMotion(useMotionReduced());
  const leaving = !useIsPresent();
  return {
    layer: { inert: leaving || undefined, "data-leaving": leaving ? "" : undefined },
    scrim: { ...motion.scrim, "data-raw-dialog": "" },
    sheet: { ...motion.sheet, "data-raw-dialog": "" },
  };
}
