import { TAKO_LOOK_GROUPS, type TakoBodyId, type TakoLookId } from "../../../../../packages/shared/tako-looks.ts";
import type { FaceLook, TakoFace } from "../faces.ts";
import type { TakoKey } from "./key.ts";
import { lookParts } from "./looks.ts";
import { drawKey, type PuppetPaint } from "./paint.ts";
import { faceLineScale, onBody } from "./style.ts";

const HANDS_FULL_OR_WRAPPED: ReadonlySet<TakoLookId> = new Set([...TAKO_LOOK_GROUPS.find((g) => g.kind === "holding")!.looks, "blanket", "shark-hood"]);
const OWN_CALM_EYES: ReadonlySet<TakoLookId> = new Set(TAKO_LOOK_GROUPS.find((g) => g.kind === "eyes")!.looks);
const LIDDED_FACES: ReadonlySet<TakoFace> = new Set(["working", "sideEye", "peek"]);
const EYES_COVERED: ReadonlySet<TakoLookId> = new Set(["shades", "white-glasses", "visor"]);

export function blinkShows(look: TakoLookId, face: TakoFace): boolean {
  return face === "content" ? OWN_CALM_EYES.has(look) : LIDDED_FACES.has(face) && !EYES_COVERED.has(look);
}

export interface TakoDress {
  ink: string;
  faceInk: string;
  body: TakoBodyId;
  look: TakoLookId;
}

export function drawTako(key: TakoKey, dress: TakoDress, face: FaceLook, id: string): string {
  const { look } = dress, stretched = onBody(key, dress.body);
  const onKey = HANDS_FULL_OR_WRAPPED.has(look) ? { ...stretched, hands: stretched.hands.map((h) => ({ ...h, r: 0 })) } : stretched;
  const paint: PuppetPaint = {
    ink: dress.ink, faceInk: dress.faceInk, face: face.face, eyesOpen: face.eyesOpen, faceLines: faceLineScale(dress.body),
    ring: look === "halo", wear: look === "shades" || look === "moustache" ? look : undefined,
  };
  return drawKey(onKey, paint, id, lookParts(look, onKey, paint, id));
}
