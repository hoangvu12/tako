import { cssBezier } from "./motion-speed";

type Bezier = readonly [number, number, number, number];

export const PHONE_CHAT_MOTION = {
  waiting: { inMs: 326, curve: [0.35, 0.27, 0.58, 1] as Bezier },
  words: { ms: 415, curve: [0.33, 0.98, 0.76, 0.97] as Bezier },
  jump: { inMs: 120, outMs: 220, scale: 0.7, drop: 4, curve: [0.2, 0, 0, 1] as Bezier },
} as const;

export function phoneChatMotionVars(): Record<string, string> {
  const { waiting, jump } = PHONE_CHAT_MOTION;
  return {
    "--phone-waiting-in": `${waiting.inMs}ms`,
    "--phone-waiting-ease": cssBezier(waiting.curve),
    "--phone-jump-in": `${jump.inMs}ms`,
    "--phone-jump-out": `${jump.outMs}ms`,
    "--phone-jump-scale": String(jump.scale),
    "--phone-jump-drop": `${jump.drop}px`,
    "--phone-jump-ease": cssBezier(jump.curve),
  };
}

export function applyPhoneChatMotion(root: HTMLElement): void {
  for (const [name, value] of Object.entries(phoneChatMotionVars())) root.style.setProperty(name, value);
}
