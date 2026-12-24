import { createRequire } from "node:module";
import { describe, expect, it } from "vite-plus/test";

const require = createRequire(import.meta.url);
const { desktopCapabilities, linuxSession, nativeDesktopActions } = require("./capabilities.cjs");

describe("desktop capabilities", () => {
  it("keeps Apple permissions, Settings, and speech actions unreachable on Linux", () => {
    expect(nativeDesktopActions("linux")).toEqual({
      appleMediaPermissions: false,
      applePrivacySettings: false,
      appleSpeech: false,
    });
    expect(nativeDesktopActions("win32")).toEqual(nativeDesktopActions("linux"));
    expect(nativeDesktopActions("darwin")).toEqual({
      appleMediaPermissions: true,
      applePrivacySettings: true,
      appleSpeech: true,
    });
  });

  it("reports a Mac with its inset title bar and its own speech recognizer", () => {
    expect(desktopCapabilities({ platform: "darwin", packaged: true })).toMatchObject({
      host: { platform: "darwin", label: "macOS", session: "unknown", packaged: true },
      windowChrome: "mac-inset",
      dictation: { available: true, engine: "apple-speech", onDevice: true },
    });
  });

  it("reports the renderer-caption window chrome on Windows", () => {
    expect(desktopCapabilities({ platform: "win32", env: { DISPLAY: ":0" } })).toMatchObject({ windowChrome: "win-caption", windowFrame: true });
  });

  it("reports the frame as the window draws it: macOS keeps its inset title bar, Windows its own title bar once made without the frame", () => {
    expect(desktopCapabilities({ platform: "darwin", frame: false })).toMatchObject({ windowChrome: "mac-inset", windowFrame: false });
    expect(desktopCapabilities({ platform: "win32", frame: false })).toMatchObject({ windowChrome: "native", windowFrame: false });
    expect(desktopCapabilities({ platform: "linux", frame: false })).toMatchObject({ windowChrome: "native", windowFrame: false });
  });

  it.each([
    ["win32", { available: true, engine: "windows-speech", onDevice: true }],
    ["linux", { available: true, engine: "fish-audio", onDevice: false }],
  ])("listens natively on Windows and through Fish Audio on Linux (%s), but not from a server's page", (platform, dictation) => {
    expect(desktopCapabilities({ platform, env: { DISPLAY: ":0" } }).dictation).toEqual(dictation);
    expect(desktopCapabilities({ platform, remote: true }).dictation).toEqual({
      available: false,
      engine: "none",
      onDevice: false,
      reasonCode: "remote-server",
    });
  });

  it("offers nothing on a system the app does not know", () => {
    const capabilities = desktopCapabilities({ platform: "freebsd", env: { DISPLAY: ":0" } });
    expect(capabilities.windowChrome).toBe("native");
    expect(capabilities.dictation.available).toBe(false);
  });

  it("detects Wayland before XWayland and distinguishes X11 and headless Linux", () => {
    expect(linuxSession("linux", { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" })).toBe("wayland");
    expect(
      linuxSession("linux", {
        XDG_SESSION_TYPE: "x11",
        WAYLAND_DISPLAY: "wayland-0",
        DISPLAY: ":0",
      }),
    ).toBe("wayland");
    expect(linuxSession("linux", { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" })).toBe("x11");
    expect(linuxSession("linux", {})).toBe("headless");
  });
});
