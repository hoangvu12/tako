const DESKTOP_PLATFORMS = new Set(["darwin", "linux", "win32"]);

/** What a page of a server on the last two releases still reads (bridge-contract.json). */
const FOR_PAGES_OF_OLDER_SERVERS = Object.freeze({
  screenPreview: Object.freeze({ available: false, interaction: "none", reasonCode: "remote-server" }),
  localComputer: Object.freeze({ available: false, support: "unsupported", enabled: false, status: "unavailable", reasonCode: "remote-server" }),
});

function normalizedPlatform(platform) {
  return DESKTOP_PLATFORMS.has(platform) ? platform : "other";
}

function nativeDesktopActions(platform) {
  const appleNative = normalizedPlatform(platform) === "darwin";
  return Object.freeze({
    appleMediaPermissions: appleNative,
    applePrivacySettings: appleNative,
    appleSpeech: appleNative,
  });
}

function linuxSession(platform, env) {
  if (platform !== "linux") return "unknown";
  const declared = String(env.XDG_SESSION_TYPE ?? "").toLowerCase();
  // A Wayland session may also expose DISPLAY for XWayland.
  if (declared === "wayland" || env.WAYLAND_DISPLAY) return "wayland";
  if (declared === "x11" || declared === "xorg") return "x11";
  if (env.DISPLAY) return "x11";
  return "headless";
}

function desktopCapabilities({
  platform = process.platform,
  env = process.env,
  packaged = false,
  homeDir = require("node:os").homedir(),
  // Whether the page draws the window's frame now.
  frame = true,
  // A remote server's page: this computer's voice is on offer only to a place the person chose.
  remote = false,
  placeSpeech = false,
} = {}) {
  const hostPlatform = normalizedPlatform(platform);
  const isMac = hostPlatform === "darwin";
  // Windows listens with its built-in recognizer (apps/desktop/resources/windows-speech.ps1). On Linux the page listens
  // itself and Fish Audio turns each clip into text (apps/web/src/lib/fish-speech.ts).
  const isWindows = hostPlatform === "win32";
  const fishListening = hostPlatform === "linux";
  const dictation = {
    available: isMac || isWindows || fishListening,
    engine: isMac ? "apple-speech" : isWindows ? "windows-speech" : fishListening ? "fish-audio" : "none",
    onDevice: isMac || isWindows,
  };
  if (!dictation.available) dictation.reasonCode = "unsupported-platform";
  if (remote && !(placeSpeech && dictation.onDevice)) {
    Object.assign(dictation, { available: false, engine: "none", onDevice: false, reasonCode: "remote-server" });
  }

  return {
    remote: Boolean(remote),
    host: {
      platform: hostPlatform,
      label:
        hostPlatform === "darwin"
          ? "macOS"
          : hostPlatform === "linux"
            ? "Linux"
            : hostPlatform === "win32"
              ? "Windows"
              : "desktop",
      session: linuxSession(hostPlatform, env),
      packaged: Boolean(packaged),
      // The sandboxed preload has no Node builtins; a remote page learns nothing about this computer's users.
      homeDir: remote ? "" : homeDir,
    },
    windowChrome:
      isMac ? "mac-inset" : hostPlatform === "win32" && frame ? "win-caption" : "native",
    windowFrame: frame !== false,
    dictation,
    ...(remote ? FOR_PAGES_OF_OLDER_SERVERS : {}),
  };
}

module.exports = {
  desktopCapabilities,
  linuxSession,
  nativeDesktopActions,
};
