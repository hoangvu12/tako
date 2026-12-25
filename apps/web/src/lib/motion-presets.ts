import { desktopMotion, DESKTOP_MOTION, type DesktopMotion } from "./desktop-motion";
import { MOTION, pacedSeconds, pacedSpring } from "./motion-speed";

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** seconds, as motion takes them */
export const DURATION = { fast: 0.12, base: 0.2 } as const;

export const REDUCED = { duration: 0.12, ease: "easeOut" } as const;

export const EASE = {
  /** --ease-drawer */
  drawer: [0.32, 0.72, 0, 1],
  out: [0.22, 1, 0.36, 1],
} as const;

export const SHEET_EXIT = { duration: pacedSeconds(0.12), ease: MOTION.easeOut } as const;

export const WIPE = { duration: 0.2, ease: EASE.out, pushFrom: "100%", popFrom: "-30%" } as const;

export const PANEL_PUSH = { duration: 0.25, ease: EASE_OUT, pushFrom: "100%", under: "-25%" } as const;

export const TOOLTIP = { openDelay: 400, closeDelay: 140, exit: 100, warm: 300 } as const;

export const BENCHO = {
  dur: { fast: 0.16, base: 0.22 },
  ease: {
    out: [0.22, 1, 0.36, 1],
  },
  spring: {
    settle: { type: "spring", stiffness: 380, damping: 34 },
    panel: { type: "spring", stiffness: 320, damping: 32, mass: 0.7 },
  },
} as const;

export function withFade<T extends object>(spring: T): T & { opacity: { duration: number } } {
  return { ...spring, opacity: { duration: BENCHO.dur.fast } };
}

export const DRAWER = {
  transition: withFade(BENCHO.spring.panel),
  scrim: { duration: 0.18 },
  closeFraction: 0.33,
  closeVelocity: 500,
} as const;

export const SPRING_SETTLE = { ...BENCHO.spring.settle, mass: 1 } as const;

export function dialogMotion(reduced: boolean, picked: DesktopMotion = desktopMotion()) {
  const ease = MOTION.easeOut;
  const leave = { duration: pacedSeconds(DURATION.fast), ease };
  if (picked.pick !== "a" && !reduced) return pickedDialogMotion(picked);
  return {
    // the whole transform string, not the scale shorthand, so the browser can run it off the main thread
    sheet: {
      initial: { opacity: 0, transform: reduced ? "none" : "scale(0.96)" },
      animate: { opacity: 1, transform: reduced ? "none" : "scale(1)", transition: reduced ? REDUCED : { duration: pacedSeconds(DURATION.base), ease } },
      exit: { opacity: 0, transform: reduced ? "none" : "scale(0.98)", transition: reduced ? REDUCED : leave },
    },
    scrim: {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: reduced ? REDUCED : { duration: pacedSeconds(BENCHO.dur.fast), ease } },
      exit: { opacity: 0, transition: reduced ? REDUCED : leave },
    },
  } as const;
}

export function phoneDialogMotion(reduced: boolean) {
  const leave = { duration: 0.14, ease: EASE_OUT } as const;
  return {
    sheet: {
      initial: { opacity: 0, transform: reduced ? "none" : "scale(0.92)" },
      animate: {
        opacity: 1,
        transform: reduced ? "none" : "scale(1)",
        transition: reduced
          ? REDUCED
          : {
              default: { type: "spring" as const, stiffness: 520, damping: 36, mass: 0.85 },
              opacity: { duration: 0.16, ease: EASE_OUT },
            },
      },
      exit: { opacity: 0, transform: reduced ? "none" : "scale(0.94)", transition: reduced ? REDUCED : leave },
    },
    scrim: {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: reduced ? REDUCED : { duration: 0.18, ease: EASE_OUT } },
      exit: { opacity: 0, transition: reduced ? REDUCED : leave },
    },
  } as const;
}

function pickedDialogMotion({ dialog: { enter, leave: away, scrimMs } }: DesktopMotion) {
  const ease = MOTION.easeOut;
  const curve = enter.curve;
  const arrive = curve && "stiffness" in curve ? { type: "spring" as const, ...pacedSpring({ ...curve, mass: 1 }) } : { duration: pacedSeconds(enter.ms / 1000), ease: curve ?? ease };
  const leave = { duration: pacedSeconds(away.ms / 1000), ease };
  return {
    sheet: {
      initial: { opacity: 0, transform: `translateY(${enter.y}px) scale(${enter.scale})`, filter: `blur(${enter.blur}px)` },
      animate: { opacity: 1, transform: "translateY(0px) scale(1)", filter: "blur(0px)", transition: { default: arrive, opacity: { duration: pacedSeconds(enter.ms / 1000), ease } } },
      exit: { opacity: 0, transform: `translateY(${away.y}px) scale(${away.scale})`, filter: "blur(0px)", transition: leave },
    },
    scrim: {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: pacedSeconds(scrimMs / 1000), ease } },
      exit: { opacity: 0, transition: leave },
    },
  } as const;
}

export function sheetLeave(picked: DesktopMotion = desktopMotion()) {
  if (picked.pick === "a") return { opacity: 0, transition: SHEET_EXIT };
  const away = picked.dialog.leave;
  return { opacity: 0, transform: `translateY(${away.y}px) scale(${away.scale})`, transition: { duration: pacedSeconds(away.ms / 1000), ease: MOTION.easeOut } };
}

export const SWAP = swapMotion(DESKTOP_MOTION);

export function swapMotion(picked: DesktopMotion) {
  if (picked.pick === "a") return {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0, transition: { duration: BENCHO.dur.base, ease: BENCHO.ease.out } },
  } as const;
  const { ms, y, blur, from } = picked.swap;
  return {
    initial: { opacity: from, y, filter: `blur(${blur}px)` },
    animate: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: pacedSeconds(ms / 1000), ease: MOTION.easeOut } },
  } as const;
}

export const SPRING = {
  fade: { type: "spring", stiffness: 420, damping: 32, mass: 1 },
  soft: { type: "spring", stiffness: 260, damping: 24, mass: 1 },
  settle: { type: "spring", stiffness: 280, damping: 22, mass: 1 },
  pop: { type: "spring", stiffness: 520, damping: 26, mass: 1 },
  lead: { type: "spring", stiffness: 620, damping: 36, mass: 1 },
  trail: { type: "spring", stiffness: 190, damping: 19, mass: 1 },
  height: { type: "spring", stiffness: 300, damping: 22, mass: 1 },
  layout: { type: "spring", bounce: 0, visualDuration: 0.3 },
} as const;
