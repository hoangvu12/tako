import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

const spawnSync = vi.hoisted(() => vi.fn((file: string) => ({ status: 0, stdout: file === "osascript" ? "/Applications/Google Chrome.app\n" : "" })));
vi.mock("node:child_process", async (original) => ({ ...await original<typeof import("node:child_process")>(), spawnSync }));

import { CHROME_FOR_TESTING_VERSION, chromeForTestingExecutable, chromeForTestingPin } from "./install.ts";
import { chromeHost, installedGoogleChrome, isHeadlessShell, legacyBrowserFound, registryData, resolveChromePlan, type ChromeHost } from "./resolve.ts";

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function host(platform: NodeJS.Platform, files: string[], options: Partial<ChromeHost> & { registry?: Record<string, string>; keys?: string[] } = {}): ChromeHost {
  const present = new Set(files);
  return {
    platform,
    arch: platform === "win32" ? "x64" : "arm64",
    env: {},
    dataDir: "/data",
    home: platform === "win32" ? "C:\\Users\\ada" : "/home/ada",
    exists: (path) => present.has(path),
    list: (directory) => [...present].filter((path) => path.startsWith(`${directory}/`)).map((path) => path.slice(directory.length + 1).split("/")[0]!),
    registryValue: (key) => options.registry?.[key] ?? null,
    registryKeyExists: (key) => options.keys?.includes(key) ?? false,
    appForBundleId: () => null,
    ...options,
  };
}

const managed = { managed: true };

describe("which Chrome the bots' browser runs", () => {
  it("is the installed Google Chrome on a Mac, found through LaunchServices first", () => {
    expect(resolveChromePlan(host("darwin", [MAC_CHROME]), managed)).toEqual({ kind: "chrome", chrome: { path: MAC_CHROME, source: "installed", name: "Google Chrome" }, fallback: chromeForTestingPin("darwin", "arm64") });
    const elsewhere = "/Volumes/Apps/Google Chrome.app";
    const found = host("darwin", [MAC_CHROME, `${elsewhere}/Contents/MacOS/Google Chrome`], { appForBundleId: (id) => id === "com.google.Chrome" ? elsewhere : null });
    expect(installedGoogleChrome(found)).toBe(`${elsewhere}/Contents/MacOS/Google Chrome`);
    expect(installedGoogleChrome(host("darwin", ["/home/ada/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]))).toBe("/home/ada/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  });

  it("skips a Google Chrome an organization manages, machine-wide or for this user, for Chrome for Testing", () => {
    for (const policy of ["/Library/Managed Preferences/com.google.Chrome.plist", "/Library/Managed Preferences/ada/com.google.Chrome.plist"]) {
      const mac = host("darwin", [MAC_CHROME, policy]);
      expect(resolveChromePlan(mac, managed)).toEqual({ kind: "download", pin: chromeForTestingPin("darwin", "arm64") });
    }
    const pin = chromeForTestingPin("darwin", "arm64")!;
    const downloaded = chromeForTestingExecutable("/data", pin);
    expect(resolveChromePlan(host("darwin", [MAC_CHROME, "/Library/Managed Preferences/com.google.Chrome.plist", downloaded]), managed))
      .toEqual({ kind: "chrome", chrome: { path: downloaded, source: "downloaded" }, fallback: null });
  });

  it("reads Windows' App Paths and machine policies from the registry", () => {
    const exe = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    const appPaths = "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe";
    const windows = host("win32", [exe], { registry: { [appPaths]: `"${exe}"` } });
    expect(resolveChromePlan(windows, managed)).toMatchObject({ kind: "chrome", chrome: { path: exe, source: "installed" } });
    const policed = host("win32", [exe], { registry: { [appPaths]: exe }, keys: ["HKLM\\SOFTWARE\\Policies\\Google\\Chrome"] });
    expect(resolveChromePlan(policed, managed)).toEqual({ kind: "legacy", reason: "Google Chrome here is managed by an organization" });
    const perUser = host("win32", ["C:\\Users\\ada\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"], { env: { LOCALAPPDATA: "C:\\Users\\ada\\AppData\\Local" } });
    expect(installedGoogleChrome(perUser)).toMatch(/AppData.Local.Google.Chrome.Application.chrome\.exe$/u);
  });

  it("parses reg.exe's default value and named values", () => {
    const output = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe\r\n    (Default)    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\r\n    Path    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\r\n";
    expect(registryData(output, undefined)).toBe("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(registryData(output, "Path")).toBe("C:\\Program Files\\Google\\Chrome\\Application");
    expect(registryData(output, "Missing")).toBeNull();
  });

  it("on a Linux desktop uses whichever browser is installed: Google Chrome, then Edge, Chromium and Brave", () => {
    const installed = ["/opt/google/chrome/chrome", "/opt/microsoft/msedge/msedge", "/usr/lib/chromium/chromium", "/opt/brave.com/brave/brave"];
    const names = ["Google Chrome", "Microsoft Edge", "Chromium", "Brave"];
    const linuxDesktop = (files: string[]) => ({ ...host("linux", files, { env: { TAKO_RESOURCES_PATH: "/opt/tako/resources" } }), arch: "x64" });
    installed.forEach((path, first) => {
      expect(resolveChromePlan(linuxDesktop(installed.slice(first)), managed)).toEqual({ kind: "chrome", chrome: { path, source: "installed", name: names[first] }, fallback: null });
    });
    expect(resolveChromePlan(linuxDesktop([]), managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform" });
  });

  it("passes over a Linux browser an organization manages for one it does not", () => {
    const linux = (files: string[]) => ({ ...host("linux", ["/opt/google/chrome/chrome", ...files]), arch: "x64" });
    const policy = "/etc/opt/chrome/policies/managed/corp.json";
    expect(resolveChromePlan(linux([policy]), managed)).toEqual({ kind: "legacy", reason: "Google Chrome here is managed by an organization" });
    expect(resolveChromePlan(linux([policy, "/opt/microsoft/msedge/msedge"]), managed)).toMatchObject({ chrome: { name: "Microsoft Edge" } });
    expect(resolveChromePlan(linux(["/etc/opt/chrome/policies/managed/README"]), managed)).toMatchObject({ chrome: { name: "Google Chrome" } });
  });

  it("keeps a Chrome for Testing that is already here before another installed browser, so a bot's profile stays with the browser that wrote it", () => {
    const own = "/home/ada/.agent-browser/browsers/chrome-153.0.8010.47/chrome";
    expect(resolveChromePlan({ ...host("linux", [own, "/usr/lib/chromium/chromium"]), arch: "x64" }, managed)).toMatchObject({ kind: "chrome", chrome: { path: own, source: "agent-browser" } });
  });

  it("uses Edge on Windows and on a Mac without Google Chrome, and downloads nothing", () => {
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    expect(resolveChromePlan(host("win32", [edge], { env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" } }), managed)).toMatchObject({ kind: "chrome", chrome: { path: edge, name: "Microsoft Edge" } });
    const macEdge = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
    expect(resolveChromePlan(host("darwin", [macEdge]), managed)).toMatchObject({ kind: "chrome", chrome: { path: macEdge, name: "Microsoft Edge" } });
  });

  it("on a server uses the Chrome for Testing agent-browser installed, newest first", () => {
    const server = host("linux", ["/home/ada/.agent-browser/browsers/chrome-152.0.1.2/chrome", "/home/ada/.agent-browser/browsers/chrome-153.0.8010.47/chrome"]);
    expect(resolveChromePlan(server, managed)).toEqual({ kind: "chrome", chrome: { path: "/home/ada/.agent-browser/browsers/chrome-153.0.8010.47/chrome", source: "agent-browser" }, fallback: null });
    expect(resolveChromePlan({ ...host("linux", []), arch: "x64" }, managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform" });
  });

  it("downloads its pinned Chrome for Testing on a Linux ARM64 server, where agent-browser's own install refuses", () => {
    expect(chromeForTestingPin("linux", "arm64")).toMatchObject({ version: CHROME_FOR_TESTING_VERSION, platform: "linux-arm64", sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) });
    expect(resolveChromePlan(host("linux", []), managed)).toEqual({ kind: "download", pin: chromeForTestingPin("linux", "arm64") });
    const pin = chromeForTestingPin("linux", "arm64")!;
    expect(chromeForTestingExecutable("/data", pin)).toBe(join("/data", "tools", "chrome", CHROME_FOR_TESTING_VERSION, "linux-arm64", "chrome-linux-arm64", "chrome"));
    expect(resolveChromePlan(host("linux", [chromeForTestingExecutable("/data", pin)]), managed)).toEqual({ kind: "chrome", chrome: { path: chromeForTestingExecutable("/data", pin), source: "downloaded" }, fallback: null });
    // a Chrome already there comes first, and an engine someone named still picks its own
    expect(resolveChromePlan(host("linux", ["/opt/google/chrome/chrome"]), managed)).toMatchObject({ kind: "chrome", chrome: { source: "installed" } });
    expect(resolveChromePlan(host("linux", []), { managed: false }).kind).toBe("legacy");
  });

  it("wraps a Chrome named by the environment, as the Docker image names its Chrome for Testing", () => {
    const named = (env: NodeJS.ProcessEnv, files: string[]) => host("linux", files, { env });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/opt/tako-browser/chrome" }, ["/opt/tako-browser/chrome"]), null))
      .toEqual({ kind: "chrome", chrome: { path: "/opt/tako-browser/chrome", source: "named" }, fallback: null });
    expect(resolveChromePlan(named({ TAKO_CHROME_PATH: "/x/chrome", AGENT_BROWSER_EXECUTABLE_PATH: "/y/chrome" }, ["/x/chrome", "/y/chrome"]), null))
      .toMatchObject({ chrome: { path: "/x/chrome" } });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/b/chrome-headless-shell-linux64/chrome-headless-shell" }, ["/b/chrome-headless-shell-linux64/chrome-headless-shell"]), managed))
      .toEqual({ kind: "legacy", reason: "the named browser is a headless shell" });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/gone/chrome" }, []), managed)).toEqual({ kind: "legacy", reason: "/gone/chrome does not exist" });
  });

  it("leaves the engine's own choice alone when agent-browser itself was named, and on TAKO_BROWSER_LEGACY_SHELL=1", () => {
    expect(resolveChromePlan(host("darwin", [MAC_CHROME]), { managed: false })).toMatchObject({ kind: "legacy" });
    expect(resolveChromePlan(host("darwin", [MAC_CHROME]), null)).toMatchObject({ kind: "legacy" });
    expect(resolveChromePlan(host("darwin", [MAC_CHROME, "/x/chrome"], { env: { TAKO_BROWSER_LEGACY_SHELL: "1", TAKO_CHROME_PATH: "/x/chrome" } }), managed))
      .toEqual({ kind: "legacy", reason: "TAKO_BROWSER_LEGACY_SHELL=1" });
  });

  it("downloads only for a platform with a SHA-256 pin, and keeps the bundled shell where none is pinned yet", () => {
    expect(chromeForTestingPin("darwin", "arm64")).toMatchObject({ version: CHROME_FOR_TESTING_VERSION, platform: "mac-arm64", sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) });
    expect(resolveChromePlan(host("darwin", []), managed)).toEqual({ kind: "download", pin: chromeForTestingPin("darwin", "arm64") });
    expect(resolveChromePlan({ ...host("darwin", []), arch: "x64" }, managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform" });
    expect(resolveChromePlan(host("win32", []), managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform" });
  });

  it("knows the headless shell by name", () => {
    expect(isHeadlessShell("/r/browser-engine/chrome/chrome-headless-shell-mac-arm64/chrome-headless-shell")).toBe(true);
    expect(isHeadlessShell("C:\\r\\chrome-headless-shell-win64\\chrome-headless-shell.exe")).toBe(true);
    expect(isHeadlessShell(MAC_CHROME)).toBe(false);
    expect(isHeadlessShell("/opt/tako-browser/chrome")).toBe(false);
  });

  it("asks LaunchServices and the registry once per host, since each answer costs a process", () => {
    spawnSync.mockClear();
    const mac = chromeHost({ dataDir: "/data", env: {}, platform: "darwin" });
    for (let i = 0; i < 3; i++) expect(mac.appForBundleId("com.google.Chrome")).toBe("/Applications/Google Chrome.app");
    expect(spawnSync).toHaveBeenCalledOnce();
    expect(spawnSync.mock.calls[0]![0]).toBe("osascript");
    spawnSync.mockClear();
    const windows = chromeHost({ dataDir: "C:\\data", env: {}, platform: "win32" });
    for (let i = 0; i < 3; i++) {
      windows.registryValue("HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe");
      windows.registryKeyExists("HKLM\\SOFTWARE\\Policies\\Google\\Chrome");
    }
    expect(spawnSync).toHaveBeenCalledTimes(2);
    expect(spawnSync.mock.calls.map((call) => call[0])).toEqual(["reg", "reg"]);
  });
});

describe("whether agent-browser finds a browser of its own on this host", () => {
  it("is false on a Linux server with no Chrome anywhere and true once any is there", () => {
    const bare = { ...host("linux", []), arch: "x64" };
    expect(resolveChromePlan(bare, managed).kind).toBe("legacy");
    expect(legacyBrowserFound(bare)).toBe(false);
    for (const files of [["/usr/bin/chromium"], ["/usr/bin/google-chrome-stable"], ["/home/ada/.agent-browser/browsers/chrome-140/chrome"],
      ["/home/ada/.cache/ms-playwright/chromium-1234/chrome-linux/chrome"], ["/home/ada/.cache/puppeteer/chrome/linux-140/chrome"]]) {
      expect(legacyBrowserFound(host("linux", files))).toBe(true);
    }
    // Chromium's Snap cannot open a profile under ~/.tako
    expect(legacyBrowserFound({ ...host("linux", ["/snap/bin/chromium", "/usr/bin/chromium-browser"]), arch: "x64" })).toBe(false);
    // other systems keep agent-browser's own judgement
    expect(legacyBrowserFound(host("darwin", []))).toBe(true);
  });
});
