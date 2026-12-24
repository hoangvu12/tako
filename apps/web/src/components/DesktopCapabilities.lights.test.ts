import { describe, expect, it } from "vite-plus/test";
import { MAC_TRAFFIC_LIGHT_CLEAR_X, roomForWindowButtons } from "./DesktopCapabilities";

const room = (windowChrome: DesktopCapabilities["windowChrome"]) => {
  const style = (roomForWindowButtons(windowChrome) ?? {}) as Record<string, string>;
  return Object.fromEntries(Object.entries(style).map(([name, px]) => [name, parseInt(px, 10)]));
};

// #81: a narrow Mac window put the bot list's button under the traffic lights
describe("the room a page leaves for the window's own buttons", () => {
  it("starts past the traffic lights on a Mac", () => {
    const mac = room("mac-inset");
    expect(mac["--narrow-button-x"]).toBeGreaterThan(76);
    // the header's lead clears the button (40px) as well
    expect(mac["--narrow-lead"]).toBeGreaterThanOrEqual(mac["--narrow-button-x"]! + 40);
    expect(mac["--caption-room"]).toBeUndefined();
    expect(MAC_TRAFFIC_LIGHT_CLEAR_X).toBeGreaterThan(76);
  });

  it("ends before minimize, maximize and close on Windows", () => {
    expect(room("win-caption")).toEqual({ "--caption-room": 136 });
  });

  it("is none where the system draws a title bar, and in a browser", () => {
    expect(room("native")).toEqual({});
  });
});
