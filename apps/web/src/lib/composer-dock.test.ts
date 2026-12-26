import { describe, expect, it } from "vite-plus/test";

import { followedEndPad, TRANSCRIPT_GAP, transcriptEndPad } from "./composer-dock";

describe("transcriptEndPad", () => {
  it("adds one gap-3 of black above the measured composer", () => {
    expect(TRANSCRIPT_GAP).toBe("0.75rem");
    expect(transcriptEndPad(72)).toBe("calc(72px + 0.75rem)");
  });

  it("ceils fractional heights so a subpixel composer cannot eat the gap", () => {
    expect(transcriptEndPad(71.2)).toBe("calc(72px + 0.75rem)");
  });

  it("does not go negative", () => {
    expect(transcriptEndPad(-4)).toBe("calc(0px + 0.75rem)");
  });

  it("uses a one-line empty-composer fallback, not the old two-row slot", () => {
    expect(transcriptEndPad(Number.NaN)).toBe("calc(64px + 0.75rem)");
  });
});

describe("followedEndPad", () => {
  it("reads the composer's live height first, so the transcript rides the pill's spring", () => {
    expect(followedEndPad(71.2)).toBe("calc(var(--composer-dock, 72px) + 0.75rem)");
  });
});
