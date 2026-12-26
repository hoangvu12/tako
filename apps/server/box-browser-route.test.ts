import { describe, expect, it } from "vite-plus/test";
import { boxBrowserRoute, browserCallComputerResource } from "./box-browser-route.ts";

describe("boxBrowserRoute", () => {
  it("uses the container the turn mounted", () => {
    expect(boxBrowserRoute({ mountedForTurn: true, inTurn: true, ownCloudBox: true, sharedComputer: false })).toBe("mounted");
  });
  it("keeps a bot without a VPS box on the host browser", () => {
    expect(boxBrowserRoute({ mountedForTurn: false, inTurn: true, ownCloudBox: false, sharedComputer: false })).toBe("host");
  });
  it("gives a browser-pinned turn of a per-bot VPS computer its own box's Chromium instead of failing the turn", () => {
    expect(boxBrowserRoute({ mountedForTurn: false, inTurn: true, ownCloudBox: true, sharedComputer: false })).toBe("own-box");
    expect(boxBrowserRoute({ mountedForTurn: false, inTurn: false, ownCloudBox: true, sharedComputer: false })).toBe("own-box");
  });
  it("gives a shared computer turn that holds no screen lease no browser, so the turn goes on instead of failing", () => {
    expect(boxBrowserRoute({ mountedForTurn: false, inTurn: true, ownCloudBox: false, sharedComputer: true })).toBe("none");
    expect(boxBrowserRoute({ mountedForTurn: false, inTurn: false, ownCloudBox: false, sharedComputer: true })).toBe("shared-box");
  });
});

describe("browserCallComputerResource", () => {
  const own = "computer:vps:this-server:bot-1";
  it("holds the mounted computer, or the per-bot box a browser-pinned turn drives, so a person's control and other turns are respected", () => {
    expect(browserCallComputerResource({ mountedResource: "computer:vps:this-server:computer_x:screen:bot-1", ownBoxResource: own, ownCloudBox: false, sharedComputer: true }))
      .toBe("computer:vps:this-server:computer_x:screen:bot-1");
    expect(browserCallComputerResource({ ownBoxResource: own, ownCloudBox: true, sharedComputer: false })).toBe(own);
  });
  it("holds no computer for a host browser, and none for a shared computer turn that gets no browser", () => {
    expect(browserCallComputerResource({ ownBoxResource: own, ownCloudBox: false, sharedComputer: false })).toBeUndefined();
    expect(browserCallComputerResource({ ownBoxResource: own, ownCloudBox: false, sharedComputer: true })).toBeUndefined();
  });
});
