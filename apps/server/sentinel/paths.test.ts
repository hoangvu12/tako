import { describe, expect, it } from "vite-plus/test";

import { defaultSentinelOut, isInside } from "./paths.ts";

describe("sentinel paths", () => {
  it("keeps Sentinel's files in the platform's state folder, outside the data dir", () => {
    expect(defaultSentinelOut("/Users/milo/.tako", "darwin", "/Users/milo", {})).toBe("/Users/milo/Library/Application Support/tako-sentinel");
    expect(defaultSentinelOut("/home/milo/.tako", "linux", "/home/milo", {})).toBe("/home/milo/.local/state/tako-sentinel");
    expect(defaultSentinelOut("/home/milo/.tako", "linux", "/home/milo", { XDG_STATE_HOME: "/var/state/milo" })).toBe("/var/state/milo/tako-sentinel");
    // a relative XDG_STATE_HOME is invalid by the spec and ignored
    expect(defaultSentinelOut("/home/milo/.tako", "linux", "/home/milo", { XDG_STATE_HOME: "state" })).toBe("/home/milo/.local/state/tako-sentinel");
    expect(defaultSentinelOut("C:\\Users\\milo\\.tako", "win32", "C:\\Users\\milo", { LOCALAPPDATA: "D:\\Local" })).toBe("D:\\Local\\tako-sentinel");
  });

  it("gives any other data dir its own subfolder, the same one every time", () => {
    const other = defaultSentinelOut("/srv/tako-data", "linux", "/home/milo", {});
    expect(other).toMatch(/^\/home\/milo\/\.local\/state\/tako-sentinel\/data-[0-9a-f]{12}$/);
    expect(defaultSentinelOut("/srv/tako-data", "linux", "/home/milo", {})).toBe(other);
    expect(defaultSentinelOut("/srv/tako-data-2", "linux", "/home/milo", {})).not.toBe(other);
  });

  it("knows when a folder is inside another", () => {
    expect(isInside("/d/tako/sentinel", "/d/tako", "linux")).toBe(true);
    expect(isInside("/d/tako", "/d/tako", "linux")).toBe(true);
    expect(isInside("/d/tako-sentinel", "/d/tako", "linux")).toBe(false);
    expect(isInside("/d", "/d/tako", "linux")).toBe(false);
    expect(isInside("C:\\d\\tako\\x", "C:\\d\\tako", "win32")).toBe(true);
  });
});
