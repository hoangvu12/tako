import type { MarkState } from "../components/mascot-engine.ts";
import { busyState } from "./director.ts";

export type TakoFace = "content" | "happy" | "excited" | "asleep" | "crying" | "sideEye" | "working" | "peek";

export interface FaceLook {
  face: TakoFace;
  eyesOpen: number;
  eyeGrow: readonly [number, number];
}

const FACES: Partial<Record<MarkState, TakoFace>> = {
  finished: "happy", happy: "happy", celebrate: "happy", notifying: "happy", approving: "happy",
  excited: "excited", laughing: "excited",
  failed: "crying", sad: "crying",
  sleeping: "asleep", drowsy: "asleep", bored: "asleep",
  blocked: "sideEye", angry: "sideEye", confused: "sideEye", suspicious: "sideEye", surprised: "sideEye", scared: "sideEye", waking: "sideEye", dragging: "sideEye",
  curious: "peek",
};

/** The face a state shows; a calm tako under the pointer peeks at it. */
export function stateFace(state: MarkState, hovered = false): TakoFace {
  const face = FACES[state] ?? (busyState(state) ? "working" : "content");
  return hovered && face === "content" ? "peek" : face;
}

const AS_DRAWN = [1, 1] as const;

/** The face drawn now: a change of face shuts the eyes on the old one and opens them on the new; a blink shuts them by lidsShut. */
export function faceLook(face: TakoFace, change: { from: TakoFace; progress: number } | null, lidsShut: number): FaceLook {
  const open = 1 - lidsShut;
  if (!change || change.from === face) return { face, eyesOpen: open, eyeGrow: AS_DRAWN };
  return { face: change.progress < 0.5 ? change.from : face, eyesOpen: open * Math.abs(1 - 2 * change.progress), eyeGrow: AS_DRAWN };
}
