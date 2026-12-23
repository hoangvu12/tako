import { describe, expect, it } from "vite-plus/test";
import { createAppSignIns } from "./app-sign-ins.ts";

describe("app sign-ins", () => {
  it("hold until the app is connected, or fifteen minutes at most", () => {
    let clock = 1_800_000_000_000;
    const signIns = createAppSignIns(() => clock);
    expect(signIns.holdsUpdates()).toBe(false);
    signIns.started("Gmail");
    expect(signIns.holdsUpdates()).toBe(true);
    signIns.settled(["slack"]);
    expect(signIns.holdsUpdates()).toBe(true);
    signIns.settled(["gmail"]);
    expect(signIns.holdsUpdates()).toBe(false);
    signIns.started("gmail");
    clock += 15 * 60_000 - 1;
    expect(signIns.holdsUpdates()).toBe(true);
    clock += 1;
    expect(signIns.holdsUpdates()).toBe(false);
  });
});
