import { describe, expect, it } from "vite-plus/test";

import { defaultSentinelOut, isInside } from "./paths.ts";

describe("sentinel paths", () => {
  it("keeps Sentinel's files in the platform's state folder, outside the data dir", () => {
    expect(defaultSentinelOut("/Users/maus/.duskbot", "darwin", "/Users/maus", {})).toBe("/Users/maus/Library/Application Support/duskbot-sentinel");
    expect(defaultSentinelOut("/home/maus/.duskbot", "linux", "/home/maus", {})).toBe("/home/maus/.local/state/duskbot-sentinel");
    expect(defaultSentinelOut("/home/maus/.duskbot", "linux", "/home/maus", { XDG_STATE_HOME: "/var/state/maus" })).toBe("/var/state/maus/duskbot-sentinel");
    // a relative XDG_STATE_HOME is invalid by the spec and ignored
    expect(defaultSentinelOut("/home/maus/.duskbot", "linux", "/home/maus", { XDG_STATE_HOME: "state" })).toBe("/home/maus/.local/state/duskbot-sentinel");
    expect(defaultSentinelOut("C:\\Users\\maus\\.duskbot", "win32", "C:\\Users\\maus", { LOCALAPPDATA: "D:\\Local" })).toBe("D:\\Local\\duskbot-sentinel");
  });

  it("gives any other data dir its own subfolder, the same one every time", () => {
    const other = defaultSentinelOut("/srv/dusk-data", "linux", "/home/maus", {});
    expect(other).toMatch(/^\/home\/maus\/\.local\/state\/duskbot-sentinel\/data-[0-9a-f]{12}$/);
    expect(defaultSentinelOut("/srv/dusk-data", "linux", "/home/maus", {})).toBe(other);
    expect(defaultSentinelOut("/srv/dusk-data-2", "linux", "/home/maus", {})).not.toBe(other);
  });

  it("knows when a folder is inside another", () => {
    expect(isInside("/d/omb/sentinel", "/d/omb", "linux")).toBe(true);
    expect(isInside("/d/omb", "/d/omb", "linux")).toBe(true);
    expect(isInside("/d/dusk-sentinel", "/d/omb", "linux")).toBe(false);
    expect(isInside("/d", "/d/omb", "linux")).toBe(false);
    expect(isInside("C:\\d\\dusk\\x", "C:\\d\\dusk", "win32")).toBe(true);
  });
});
