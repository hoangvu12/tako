const browserCapabilities: DesktopCapabilities = {
  host: {
    platform: "other",
    label: "browser",
    session: "unknown",
    packaged: false,
  },
  windowChrome: "native",
  dictation: {
    available: false,
    engine: "none",
    onDevice: false,
    reasonCode: "desktop-app-required",
  },
};

let cached: DesktopCapabilities | null = null;

export function initialDesktopCapabilities(): DesktopCapabilities {
  const platform = typeof window === "undefined" ? undefined : window.takoDesktop?.platform;
  if (!platform) return browserCapabilities;
  const isMac = platform === "darwin";
  const isWindows = platform === "win32";
  const fishListening = platform === "linux";
  const dictation: DesktopCapabilities["dictation"] = {
    available: isMac || isWindows || fishListening,
    engine: isMac ? "apple-speech" : isWindows ? "windows-speech" : fishListening ? "fish-audio" : "none",
    onDevice: isMac || isWindows,
  };
  if (!dictation.available) dictation.reasonCode = "unsupported-platform";
  return {
    ...browserCapabilities,
    host: {
      ...browserCapabilities.host,
      platform: platform === "darwin" || platform === "linux" || platform === "win32" ? platform : "other",
      label: platform === "darwin" ? "macOS" : platform === "linux" ? "Linux" : platform === "win32" ? "Windows" : "Desktop",
    },
    windowChrome: isMac ? "mac-inset" : platform === "win32" ? "win-caption" : "native",
    dictation,
  };
}

export async function loadDesktopCapabilities(): Promise<DesktopCapabilities> {
  if (cached) return cached;
  if (!window.takoDesktop?.getCapabilities) return browserCapabilities;
  try {
    cached = await window.takoDesktop.getCapabilities();
  } catch {
    cached = browserCapabilities;
  }
  return cached;
}

export function desktopCapabilitiesNow(): DesktopCapabilities {
  return cached ?? initialDesktopCapabilities();
}

export function cacheDesktopCapabilities(capabilities: DesktopCapabilities): DesktopCapabilities {
  cached = capabilities;
  return capabilities;
}

export function askResetBridge() {
  return typeof window === "undefined" ? undefined : window.takoDesktop?.approvals;
}
