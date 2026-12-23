import { describe, expect, it } from "vite-plus/test";

import { assertModelVariantSupported } from "./member-turn.ts";

describe("a saved model variant", () => {
  it("is refused when the returning engine cannot apply it", () => {
    expect(() => assertModelVariantSupported({ variant: "low" }, {})).toThrow("saved model variant");
    expect(() => assertModelVariantSupported({ variant: "" }, { modelVariants: true })).toThrow("saved model variant");
    expect(() => assertModelVariantSupported({ variant: "low", effort: "high" }, { modelVariants: true })).toThrow("saved model variant");
    expect(() => assertModelVariantSupported({}, {})).not.toThrow();
    // The runtime ACP allowlist, not a global effort enum, governs these IDs.
    for (const variant of ["none", "minimal", "custom/Deep_mode"]) {
      expect(() => assertModelVariantSupported({ variant }, { modelVariants: true })).not.toThrow();
    }
  });
});
