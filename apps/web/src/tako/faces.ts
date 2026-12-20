import type { MarkState } from "../components/mascot-engine.ts";
import type { Pair, TakoFrame } from "./animator.ts";
import type { FaceName } from "./clips.ts";

export type TakoFace = "content" | "happy" | "excited" | "asleep" | "crying" | "sideEye" | "working" | "peek";

export interface FaceLook {
  face: TakoFace;
  eyesOpen: number;
  eyeGrow: Pair;
}

const CLOSED_EYED: ReadonlySet<MarkState> = new Set([
  "idle", "listening", "finished", "failed", "sleeping", "happy", "excited", "laughing", "proud", "playful", "shy", "sad", "drowsy", "bored",
  "celebrate", "approving", "humming", "logo", "showcase", "turntable",
]);
const WARY: ReadonlySet<MarkState> = new Set(["blocked", "angry", "confused", "suspicious"]);
const GLEEFUL: ReadonlySet<MarkState> = new Set(["excited", "laughing"]);

const SQUINT_OPEN = 0.4;
const STARTLED_GROW = 1.3;
const STUDYING_GROW = 1.15;
const STUDYING_LEAN = 1.225;
const STUDYING_FULL_TURN_DEGREES = 20;

function drawn(state: MarkState, name: FaceName, yaw: number): FaceLook {
  const plain = (face: TakoFace): FaceLook => ({ face, eyesOpen: 1, eyeGrow: [1, 1] });
  if (name === "happy") return plain(GLEEFUL.has(state) ? "excited" : "happy");
  if (name === "sad") return plain("crying");
  if (name === "sleepy") return plain("asleep");
  if (name === "calm") return plain("content");
  if (name === "confused" || WARY.has(state)) return plain("sideEye");
  if (name === "squinted") return { face: "working", eyesOpen: SQUINT_OPEN, eyeGrow: [1, 1] };
  if (state === "idle") return plain(name === "surprised" ? "peek" : "content");
  if (CLOSED_EYED.has(state)) return plain("content");
  if (name === "surprised") return { face: "working", eyesOpen: 1, eyeGrow: [STARTLED_GROW, STARTLED_GROW] };
  if (name === "inspecting") {
    const toward = Math.min(1, Math.max(-1, yaw / STUDYING_FULL_TURN_DEGREES));
    return { face: "working", eyesOpen: 1, eyeGrow: [STUDYING_GROW * STUDYING_LEAN ** -toward, STUDYING_GROW * STUDYING_LEAN ** toward] };
  }
  return plain("working");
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
