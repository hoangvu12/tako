import { useState } from "react";

export type SlotGlyph = "waveform" | "arrow-up";

export function useGlyphSwap({ shape, glyph, held }: { shape: string; glyph: SlotGlyph | null; held: boolean }) {
  const [shown, setShown] = useState({ shape, glyph, held, from: null as SlotGlyph | null, fromHeld: false, swaps: 0 });
  if (shown.shape !== shape) {
    setShown(shown.glyph === glyph
      ? { ...shown, shape, held }
      : { shape, glyph, held, from: shown.glyph, fromHeld: shown.held, swaps: shown.swaps + 1 });
  }
  const swapped = shown.swaps > 0;
  return {
    marks: { "data-glyph-swap": swapped ? "" : undefined, "data-glyph-from-held": swapped && shown.fromHeld ? "" : undefined },
    leaving: swapped && shown.from && glyph && shown.from !== glyph ? { glyph: shown.from, key: shown.swaps } : null,
  };
}
