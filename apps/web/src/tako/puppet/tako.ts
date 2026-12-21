import { TAKO_LOOK_GROUPS, type TakoBodyId, type TakoLookId } from "../../../../../packages/shared/tako-looks.ts";
import type { FaceLook, TakoFace } from "../faces.ts";
import type { TakoKey } from "./key.ts";
import { lookParts } from "./looks.ts";
import { drawKey, type PuppetPaint } from "./paint.ts";
import { faceLineScale, onBody } from "./style.ts";

const HANDS_FULL_OR_WRAPPED: ReadonlySet<TakoLookId> = new Set([...TAKO_LOOK_GROUPS.find((g) => g.kind === "holding")!.looks, "blanket", "shark-hood"]);
const OWN_CALM_EYES: ReadonlySet<TakoLookId> = new Set(TAKO_LOOK_GROUPS.find((g) => g.kind === "eyes")!.looks);
const LIDDED_FACES: ReadonlySet<TakoFace> = new Set(["working", "sideEye", "peek"]);

/** Whether a blink shows on this face in this look: its eyes are drawn open, not as dashes, lines or behind shades. */
export function lidsShow(look: TakoLookId, face: TakoFace): boolean {
  return face === "content" ? OWN_CALM_EYES.has(look) : LIDDED_FACES.has(face) && look !== "shades";
}

export interface TakoDress {
  /** The body's colour: any CSS colour. */
  ink: string;
  faceInk: string;
  body: TakoBodyId;
  look: TakoLookId;
}

/**
 * One key of a move drawn for one bot as SVG markup in the key's frame pixels: stretched onto the bot's body, wearing its look and
 * showing the face its state asks for. `key` is as the move gives it, before any body's stretch. `id` makes the clip ids unique on the page.
 */
export function drawTako(key: TakoKey, dress: TakoDress, face: FaceLook, id: string): string {
  const { look } = dress, stretched = onBody(key, dress.body);
  const onKey = HANDS_FULL_OR_WRAPPED.has(look) ? { ...stretched, hands: stretched.hands.map((h) => ({ ...h, r: 0 })) } : stretched;
  const paint: PuppetPaint = {
    ink: dress.ink, faceInk: dress.faceInk, face: face.face, eyesOpen: face.eyesOpen, faceLines: faceLineScale(dress.body),
    ring: look === "halo", wear: look === "shades" || look === "moustache" ? look : undefined,
  };
  return drawKey(onKey, paint, id, lookParts(look, onKey, paint, id));
}
