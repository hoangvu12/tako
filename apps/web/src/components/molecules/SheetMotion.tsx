import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

export function useMotionReduced(): boolean {
  const system = useReducedMotion();
  return Boolean(system) || (typeof document !== "undefined" && document.documentElement?.dataset?.reducedMotion === "true");
}

const MOTION_PROPS = ["initial", "animate", "exit", "transition", "variants", "custom", "whileTap", "whileHover", "onAnimationComplete"] as const;

const hasWindow = () => typeof window !== "undefined" && typeof window.addEventListener === "function";

function rest<P extends object>(props: P): P {
  const plain = { ...props } as Record<string, unknown>;
  for (const key of MOTION_PROPS) delete plain[key];
  return plain as P;
}

export function MotionDiv(props: HTMLMotionProps<"div">) {
  return hasWindow() ? <motion.div {...props} /> : <div {...(rest(props) as React.HTMLAttributes<HTMLDivElement>)} />;
}
