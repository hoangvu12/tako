import { describe, expect, it } from "vite-plus/test";
import { MIN_MOBILE_APP_LEVEL, MOBILE_APP_LEVEL, phoneTooOld } from "../../../../../packages/shared/server-api";
import { storeUrl } from "./phone-update";

describe("phone and server versions", () => {
  it("this build is never too old for this build's own server", () => {
    expect(MIN_MOBILE_APP_LEVEL).toBeLessThanOrEqual(MOBILE_APP_LEVEL);
    expect(phoneTooOld({ capabilities: { minMobile: MIN_MOBILE_APP_LEVEL } })).toBe(false);
  });

  it("is too old only when the server says a higher level, never when it says nothing usable", () => {
    expect(phoneTooOld({ capabilities: { minMobile: MOBILE_APP_LEVEL + 1 } })).toBe(true);
    for (const said of [null, {}, { capabilities: {} }, { capabilities: { minMobile: "9" } }, { capabilities: { minMobile: 1.5 } }]) expect(phoneTooOld(said)).toBe(false);
  });

  it("sends an iPhone to its store and every other phone to the releases page", () => {
    expect(storeUrl("android")).toBe("https://github.com/hoangvu12/tako/releases");
    expect(storeUrl("ios"), "the listed iPhone app").toBe("https://apps.apple.com/app/id6834725640");
    expect(storeUrl("web")).toBe("https://github.com/hoangvu12/tako/releases");
  });
});
