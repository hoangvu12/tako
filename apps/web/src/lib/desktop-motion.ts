import { cssBezier, MOTION, pacedMs, springTiming } from "./motion-speed";

export type DesktopMotionPick = "a" | "b" | "c";

export type Enter = { ms: number; curve: Curve | null; scale: number; blur: number };
type Spring = { stiffness: number; damping: number };
type Curve = readonly [number, number, number, number] | Spring;
type Swap = { ms: number; y: number; blur: number; from: number };

export type DesktopMotion = {
  pick: DesktopMotionPick;
  palette: { enter: Enter | null };
  menu: { enter: Pick<Enter, "ms" | "scale">; leave: { ms: number; scale: number } };
  dialog: { enter: Enter; leave: { ms: number }; scrimMs: number };
  swap: Swap;
  sidebar: { ms: number; curve: Curve | "soft" };
  chatSwitch: Swap | null;
  toast: { ms: number; curve: Curve | "ease"; y: string; scale: number } | null;
  press: { scale: number; soft: number; downMs: number; upMs: number; up: Curve | "release" };
};

const OUT = null;
const DRAWER = [0.32, 0.72, 0, 1] as const;
const EMIL_OUT = [0.23, 1, 0.32, 1] as const;

export const DESKTOP_MOTIONS: Record<DesktopMotionPick, DesktopMotion> = {
  a: {
    pick: "a",
    palette: { enter: null },
    menu: { enter: { ms: 120, scale: 0.97 }, leave: { ms: 80, scale: 0.98 } },
    dialog: { enter: { ms: 200, curve: OUT, scale: 0.96, blur: 0 }, leave: { ms: 120 }, scrimMs: 160 },
    swap: { ms: 220, y: 6, blur: 0, from: 0 },
    sidebar: { ms: 500, curve: "soft" },
    chatSwitch: null,
    toast: null,
    press: { scale: 0.96, soft: 0.985, downMs: 160, upMs: 200, up: "release" },
  },
  b: {
    pick: "b",
    palette: { enter: { ms: 100, curve: OUT, scale: 0.98, blur: 2 } },
    menu: { enter: { ms: 110, scale: 0.96 }, leave: { ms: 70, scale: 0.97 } },
    dialog: { enter: { ms: 200, curve: OUT, scale: 0.97, blur: 3 }, leave: { ms: 100 }, scrimMs: 160 },
    swap: { ms: 120, y: 0, blur: 2, from: 0 },
    sidebar: { ms: 300, curve: DRAWER },
    chatSwitch: { ms: 100, y: 0, blur: 2, from: 0.5 },
    toast: { ms: 286, curve: "ease", y: "100%", scale: 1 },
    press: { scale: 0.97, soft: 0.99, downMs: 100, upMs: 160, up: EMIL_OUT },
  },
  c: {
    pick: "c",
    palette: { enter: { ms: 150, curve: { stiffness: 520, damping: 34 }, scale: 0.96, blur: 4 } },
    menu: { enter: { ms: 180, scale: 0.94 }, leave: { ms: 90, scale: 0.96 } },
    dialog: { enter: { ms: 260, curve: { stiffness: 380, damping: 28 }, scale: 0.94, blur: 6 }, leave: { ms: 105 }, scrimMs: 200 },
    swap: { ms: 200, y: 8, blur: 4, from: 0 },
    sidebar: { ms: 420, curve: "soft" },
    chatSwitch: { ms: 180, y: 6, blur: 4, from: 0 },
    toast: { ms: 320, curve: { stiffness: 420, damping: 26 }, y: "16px", scale: 0.96 },
    press: { scale: 0.95, soft: 0.98, downMs: 120, upMs: 380, up: { stiffness: 600, damping: 24 } },
  },
};

export const DESKTOP_MOTION: DesktopMotion = DESKTOP_MOTIONS.b;

const SOFT = "var(--tako-spring-soft)";

export function cssCurve(curve: Curve | null | "soft" | "ease" | "release"): string {
  if (curve === "soft") return SOFT;
  if (curve === "ease") return "ease";
  if (curve === "release") return "var(--tako-ease-release)";
  if (curve === null) return cssBezier(MOTION.easeOut);
  if ("stiffness" in curve) return springTiming(curve.stiffness, curve.damping).easing;
  return cssBezier(curve);
}

export function desktopMotionVars(motion: DesktopMotion = DESKTOP_MOTION): Record<string, string> {
  const ms = (value: number) => `${pacedMs(value)}ms`;
  const enter = (prefix: string, e: Enter) => ({
    [`--dm-${prefix}-ms`]: ms(e.ms), [`--dm-${prefix}-ease`]: cssCurve(e.curve),
    [`--dm-${prefix}-scale`]: String(e.scale), [`--dm-${prefix}-blur`]: `${e.blur}px`,
  });
  const vars: Record<string, string> = {
    "--dm-menu-ms": ms(motion.menu.enter.ms), "--dm-menu-scale": String(motion.menu.enter.scale),
    "--dm-menu-out-ms": ms(motion.menu.leave.ms), "--dm-menu-out-scale": String(motion.menu.leave.scale),
    ...enter("dialog", motion.dialog.enter),
    "--dm-scrim-ms": ms(motion.dialog.scrimMs), "--dm-dialog-out-ms": ms(motion.dialog.leave.ms),
    "--dm-swap-ms": ms(motion.swap.ms), "--dm-swap-y": `${motion.swap.y}px`, "--dm-swap-blur": `${motion.swap.blur}px`, "--dm-swap-from": String(motion.swap.from),
    "--dm-sidebar-ms": ms(motion.sidebar.ms), "--dm-sidebar-ease": cssCurve(motion.sidebar.curve),
    "--dm-press-scale": String(motion.press.scale), "--dm-press-soft": String(motion.press.soft),
    "--dm-press-down-ms": `${motion.press.downMs}ms`, "--dm-press-up-ms": `${motion.press.upMs}ms`, "--dm-press-up-ease": cssCurve(motion.press.up),
  };
  if (motion.palette.enter) Object.assign(vars, enter("palette", motion.palette.enter));
  if (motion.toast) Object.assign(vars, { "--dm-toast-ms": ms(motion.toast.ms), "--dm-toast-ease": cssCurve(motion.toast.curve), "--dm-toast-y": motion.toast.y, "--dm-toast-scale": String(motion.toast.scale) });
  return vars;
}

export function applyDesktopMotion(root: HTMLElement, motion: DesktopMotion = DESKTOP_MOTION): void {
  if (motion.pick === "a" || root.dataset.mobileApp) return;
  root.dataset.desktopMotion = motion.pick;
  for (const [name, value] of Object.entries(desktopMotionVars(motion))) root.style.setProperty(name, value);
}

export function desktopMotion(): DesktopMotion {
  if (typeof document !== "undefined" && document.documentElement?.dataset?.mobileApp) return DESKTOP_MOTIONS.a;
  return DESKTOP_MOTION;
}
