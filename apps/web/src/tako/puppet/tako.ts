import type { TakoBodyId, TakoLookId } from "../../../../../packages/shared/tako-looks.ts";
import type { FaceLook } from "../faces.ts";
import type { TakoKey } from "./key.ts";
import { drawKey } from "./paint.ts";
import { faceLineScale, onBody } from "./style.ts";

/** What one bot's tako always wears, whatever it is doing. */
export interface TakoDress {
  /** The body's colour: any CSS colour. */
  ink: string;
  /** The face's line colour. */
  faceInk: string;
  body: TakoBodyId;
  look: TakoLookId;
}

/**
 * One key of a move drawn for one bot as SVG markup in the key's frame pixels: stretched onto the bot's body, wearing its look and
 * showing the face its state asks for. `key` is as the move gives it, before any body's stretch. `id` makes the clip ids unique on the page.
 */
export function drawTako(key: TakoKey, dress: TakoDress, face: FaceLook, id: string): string {
  const { look } = dress;
  return drawKey(onBody(key, dress.body), {
    ink: dress.ink, faceInk: dress.faceInk, face: face.face, eyesOpen: face.eyesOpen, eyeGrow: face.eyeGrow, faceLines: faceLineScale(dress.body),
    ring: look === "halo", wear: look === "shades" || look === "moustache" ? look : undefined,
  }, id);
}
