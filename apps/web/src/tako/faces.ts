import type { MarkState } from "../components/mascot-engine.ts";
import type { Pair, TakoFrame } from "./animator.ts";
import type { FaceName } from "./clips.ts";
import { busyState } from "./director.ts";

export type TakoFace = "content" | "happy" | "excited" | "asleep" | "crying" | "sideEye" | "working" | "peek";

export interface FaceLook {
  face: TakoFace;
  eyesOpen: number;
  eyeGrow: Pair;
}

const WARY: ReadonlySet<MarkState> = new Set(["blocked", "angry", "confused", "suspicious"]);
const GLEEFUL: ReadonlySet<MarkState> = new Set(["excited", "laughing"]);

const RELAXED_OPEN = 0.75;
const SQUINT_OPEN = 0.4;
const STARTLED_GROW = 1.3;
const STUDYING_GROW = 1.15;
const STUDYING_LEAN = 1.225;
const STUDYING_FULL_TURN_DEGREES = 20;

const plain = (face: TakoFace, eyesOpen = 1): FaceLook => ({ face, eyesOpen, eyeGrow: [1, 1] });

function busyEyes(name: FaceName, yaw: number): FaceLook {
  if (name === "calm") return plain("working", RELAXED_OPEN);
  if (name === "squinted") return plain("working", SQUINT_OPEN);
  if (name === "surprised") return { face: "working", eyesOpen: 1, eyeGrow: [STARTLED_GROW, STARTLED_GROW] };
  if (name === "inspecting") {
    const toward = Math.min(1, Math.max(-1, yaw / STUDYING_FULL_TURN_DEGREES));
    return { face: "working", eyesOpen: 1, eyeGrow: [STUDYING_GROW * STUDYING_LEAN ** -toward, STUDYING_GROW * STUDYING_LEAN ** toward] };
  }
  return plain("working");
}

function drawn(state: MarkState, name: FaceName, yaw: number): FaceLook {
  if (name === "happy" || state === "notifying") return plain(GLEEFUL.has(state) ? "excited" : "happy");
  if (name === "sad") return plain("crying");
  if (name === "sleepy") return plain("asleep");
  if (busyState(state)) return busyEyes(name, yaw);
  if (WARY.has(state)) return plain("sideEye");
  if (state === "curious" || (state === "idle" && name === "surprised")) return plain("peek");
  if (name === "surprised" || name === "confused") return plain("sideEye");
  return plain("content");
}

export function faceLook(state: MarkState, frame: Pick<TakoFrame, "face" | "faceChange" | "lidsShut" | "degrees">): FaceLook {
  const yaw = frame.degrees[1], lidsOpen = 1 - frame.lidsShut;
  const to = drawn(state, frame.face, yaw);
  if (!frame.faceChange) return { ...to, eyesOpen: to.eyesOpen * lidsOpen };
  const from = drawn(state, frame.faceChange.from, yaw), mix = frame.faceChange.progress;
  if (from.face === to.face) {
    const between = (a: number, b: number) => a + (b - a) * mix;
    return { face: to.face, eyesOpen: between(from.eyesOpen, to.eyesOpen) * lidsOpen, eyeGrow: [between(from.eyeGrow[0], to.eyeGrow[0]), between(from.eyeGrow[1], to.eyeGrow[1])] };
  }
  const leaving = mix < 0.5, shown = leaving ? from : to;
  return { ...shown, eyesOpen: shown.eyesOpen * lidsOpen * Math.abs(1 - 2 * mix) };
}
