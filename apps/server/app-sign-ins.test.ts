import { describe, expect, it } from "vite-plus/test";
import { APP_SIGN_IN_HOLD_MS, createAppSignIns } from "./app-sign-ins.ts";

describe("app sign-ins", () => {
  it("hold until the app is connected, or ten minutes at most", () => {
    let clock = 1_800_000_000_000;
    const signIns = createAppSignIns(() => clock);
    expect(signIns.active()).toBe(false);
    signIns.started("Gmail");
    expect(signIns.active()).toBe(true);
    signIns.settled(["slack"]);
    expect(signIns.active()).toBe(true);
    signIns.settled(["gmail"]);
    expect(signIns.active()).toBe(false);
    signIns.started("gmail");
    clock += APP_SIGN_IN_HOLD_MS - 1;
    expect(signIns.active()).toBe(true);
    clock += 1;
    expect(signIns.active()).toBe(false);
  });
});
