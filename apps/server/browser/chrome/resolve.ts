// Which browser the bots run. The person's installed Google Chrome comes first, then a Chrome for Testing that is already
// here, then another installed browser of the Chrome family; one is downloaded only when none of them is. An installed
// browser an organization manages is passed over: its policies can switch off remote debugging or force extensions in.
// Nothing switches browsers mid-session.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { posix, resolve, win32 } from "node:path";

import { chromeForTestingExecutable, chromeForTestingPin, type ChromeForTestingPin } from "./install.ts";

export type ChromeSource = "installed" | "downloaded" | "named" | "agent-browser";

export interface FoundChrome { path: string; source: ChromeSource; name?: string }

export type ChromePlan =
  /** `fallback` is the download to use when the installed Chrome cannot be started headless. */
  | { kind: "chrome"; chrome: FoundChrome; fallback: ChromeForTestingPin | null }
  | { kind: "download"; pin: ChromeForTestingPin }
  | { kind: "legacy"; reason: string };

export interface ChromeHost {
  platform: NodeJS.Platform;
  arch: string;
  env: NodeJS.ProcessEnv;
  dataDir: string;
  home: string;
  exists(path: string): boolean;
  list(directory: string): string[];
  /** A registry value's data, null when the key or value is missing; `name` omitted reads the key's default value. */
  registryValue(key: string, name?: string): string | null;
  registryKeyExists(key: string): boolean;
  /** LaunchServices' answer for a bundle id on macOS. */
  appForBundleId(bundleId: string): string | null;
}

export interface ChromeEngine {
  /** The agent-browser Tako installed and manages; an engine someone named picks its own browser unless a Chrome is named too. */
  managed: boolean;
}

interface InstallableBrowser {
  name: string;
  mac: { bundleId: string; app: string };
  windows?: { program: string; folder: string; policies: string };
  linux: { programs: readonly string[]; policies: string };
}

const GOOGLE_CHROME: InstallableBrowser = {
  name: "Google Chrome",
  mac: { bundleId: "com.google.Chrome", app: "Google Chrome" },
  windows: { program: "chrome.exe", folder: "Google\\Chrome\\Application", policies: "Google\\Chrome" },
  linux: { programs: ["/opt/google/chrome/chrome"], policies: "/etc/opt/chrome/policies/managed" },
};

/** Brave comes last because its Shields change the pages a bot reads. Chromium's Snap is left out: its confinement keeps it
 * from opening a profile, an upload or a download in a hidden folder such as ~/.tako. */
const OTHER_BROWSERS: readonly InstallableBrowser[] = [
  {
    name: "Microsoft Edge",
    mac: { bundleId: "com.microsoft.edgemac", app: "Microsoft Edge" },
    windows: { program: "msedge.exe", folder: "Microsoft\\Edge\\Application", policies: "Microsoft\\Edge" },
    linux: { programs: ["/opt/microsoft/msedge/msedge"], policies: "/etc/opt/edge/policies/managed" },
  },
  {
    name: "Chromium",
    mac: { bundleId: "org.chromium.Chromium", app: "Chromium" },
    linux: { programs: ["/usr/lib/chromium/chromium", "/usr/lib64/chromium-browser/chromium-browser"], policies: "/etc/chromium/policies/managed" },
  },
  {
    name: "Brave",
    mac: { bundleId: "com.brave.Browser", app: "Brave Browser" },
    windows: { program: "brave.exe", folder: "BraveSoftware\\Brave-Browser\\Application", policies: "BraveSoftware\\Brave" },
    linux: { programs: ["/opt/brave.com/brave/brave"], policies: "/etc/brave/policies/managed" },
  },
];

const MAC_POLICIES = "/Library/Managed Preferences";
const WINDOWS_APP_PATHS = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths";
const AGENT_BROWSER_LAYOUTS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  linux: "chrome",
  win32: "chrome.exe",
};

const paths = (platform: NodeJS.Platform) => platform === "win32" ? win32 : posix;

/** Chromium's headless shell cannot pass for Chrome: its TLS handshake differs and it has no `window.chrome`. */
export function isHeadlessShell(path: string): boolean {
  return /chrome-headless-shell/iu.test(path);
}

function installedProgram(host: ChromeHost, { mac, windows, linux }: InstallableBrowser): string | null {
  const { join } = paths(host.platform);
  const candidates: string[] = [];
  if (host.platform === "darwin") {
    const folders = [host.appForBundleId(mac.bundleId), `/Applications/${mac.app}.app`, join(host.home, "Applications", `${mac.app}.app`)];
    for (const folder of folders) if (folder) candidates.push(join(folder, "Contents/MacOS", mac.app));
  } else if (host.platform === "win32" && windows) {
    for (const hive of ["HKLM", "HKCU"]) {
      const registered = host.registryValue(`${hive}\\${WINDOWS_APP_PATHS}\\${windows.program}`);
      if (registered) candidates.push(registered.replace(/^"|"$/gu, ""));
    }
    for (const root of [host.env.ProgramFiles, host.env["ProgramFiles(x86)"], host.env.LOCALAPPDATA]) {
      if (root) candidates.push(join(root, windows.folder, windows.program));
    }
  } else if (host.platform === "linux") {
    candidates.push(...linux.programs);
  }
  return candidates.find((candidate) => host.exists(candidate)) ?? null;
}

export function installedGoogleChrome(host: ChromeHost): string | null {
  return installedProgram(host, GOOGLE_CHROME);
}

function usableBrowser(host: ChromeHost, browsers: readonly InstallableBrowser[]): FoundChrome | null {
  for (const browser of browsers) {
    const path = installedProgram(host, browser);
    if (path && !policyManaged(host, browser)) return { path, source: "installed", name: browser.name };
  }
  return null;
}

/** Machine policies only: a managed browser is passed over for one in profiles of Tako's own. */
function policyManaged(host: ChromeHost, { mac, windows, linux }: InstallableBrowser): boolean {
  const { basename, join } = paths(host.platform);
  if (host.platform === "darwin") {
    const user = host.env.USER || basename(host.home);
    return host.exists(join(MAC_POLICIES, `${mac.bundleId}.plist`)) || host.exists(join(MAC_POLICIES, user, `${mac.bundleId}.plist`));
  }
  if (host.platform === "win32") return windows !== undefined && host.registryKeyExists(`HKLM\\SOFTWARE\\Policies\\${windows.policies}`);
  if (host.platform === "linux") return host.list(linux.policies).some((name) => name.endsWith(".json"));
  return false;
}

/** The Chrome for Testing `agent-browser install` unpacked for this user, newest first. */
export function agentBrowserChrome(host: ChromeHost): string | null {
  const layout = AGENT_BROWSER_LAYOUTS[host.platform];
  if (!layout) return null;
  const { join } = paths(host.platform);
  const browsers = join(host.home, ".agent-browser", "browsers");
  const versions = host.list(browsers).filter((name) => name.startsWith("chrome-")).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return versions.map((version) => join(browsers, version, layout)).find((candidate) => host.exists(candidate)) ?? null;
}

const LINUX_SYSTEM_CHROMES = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"];

export function anyChrome(host: ChromeHost): string | null {
  const system = host.platform === "linux" ? LINUX_SYSTEM_CHROMES.find((path) => host.exists(path)) : undefined;
  const other = () => OTHER_BROWSERS.map((browser) => installedProgram(host, browser)).find((path) => path !== null);
  return installedGoogleChrome(host) ?? agentBrowserChrome(host) ?? other() ?? system ?? null;
}

/** agent-browser's own search when it keeps its own browser (a "legacy" plan): its cache, a system Chrome or Chromium,
 * Puppeteer's and Playwright's caches. False when none is there, so the host's browser tools would only fail. */
export function legacyBrowserFound(host: ChromeHost): boolean {
  if (host.platform !== "linux") return true;
  if (anyChrome(host)) return true;
  const { join } = paths(host.platform);
  const cache = join(host.home, ".cache");
  if (host.list(join(cache, "puppeteer")).some((name) => name.startsWith("chrome"))) return true;
  return host.list(join(cache, "ms-playwright")).some((name) => /^chromium(?:-|_headless_shell-)\d+$/u.test(name));
}

export function resolveChromePlan(host: ChromeHost, engine: ChromeEngine | null): ChromePlan {
  const { env, platform } = host;
  if (env.TAKO_BROWSER_LEGACY_SHELL?.trim() === "1") return { kind: "legacy", reason: "TAKO_BROWSER_LEGACY_SHELL=1" };
  const named = env.TAKO_CHROME_PATH?.trim() || env.AGENT_BROWSER_EXECUTABLE_PATH?.trim();
  if (named) {
    if (isHeadlessShell(named)) return { kind: "legacy", reason: "the named browser is a headless shell" };
    if (!host.exists(named)) return { kind: "legacy", reason: `${named} does not exist` };
    return { kind: "chrome", chrome: { path: paths(platform).isAbsolute(named) ? named : resolve(named), source: "named" }, fallback: null };
  }
  if (!engine?.managed) return { kind: "legacy", reason: "agent-browser was named, so it picks its own browser" };
  // Linux x64 takes the Chrome for Testing `agent-browser install` fetches; agent-browser fetches none for Linux ARM64.
  const pin = platform === "darwin" || platform === "win32" || (platform === "linux" && host.arch === "arm64") ? chromeForTestingPin(platform, host.arch) : null;
  const google = usableBrowser(host, [GOOGLE_CHROME]);
  if (google) return { kind: "chrome", chrome: google, fallback: pin };
  const own = agentBrowserChrome(host);
  if (own) return { kind: "chrome", chrome: { path: own, source: "agent-browser" }, fallback: null };
  const downloaded = pin && chromeForTestingExecutable(host.dataDir, pin);
  if (downloaded && host.exists(downloaded)) return { kind: "chrome", chrome: { path: downloaded, source: "downloaded" }, fallback: null };
  const other = usableBrowser(host, OTHER_BROWSERS);
  if (other) return { kind: "chrome", chrome: other, fallback: pin };
  if (pin) return { kind: "download", pin };
  const managed = [GOOGLE_CHROME, ...OTHER_BROWSERS].find((browser) => installedProgram(host, browser));
  return { kind: "legacy", reason: managed ? `${managed.name} here is managed by an organization` : "no Chrome is installed and none is pinned for this platform" };
}

function registryQuery(args: string[]): string | null {
  const result = spawnSync("reg", ["query", ...args], { encoding: "utf8", timeout: 5_000, windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}

/** `reg query` prints `    (Default)    REG_SZ    C:\…\chrome.exe`. */
export function registryData(output: string, name: string | undefined): string | null {
  for (const line of output.split(/\r?\n/u)) {
    const match = /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/u.exec(line);
    if (match && (name === undefined ? /^\(.*\)$/u.test(match[1]!) : match[1] === name)) return match[2]!.trim() || null;
  }
  return null;
}

/** NSWorkspace's application lookup, which is what `open -b` uses; a missing app answers nothing. */
function launchServicesApp(bundleId: string): string | null {
  const script = `ObjC.import("AppKit"); const url = $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(${JSON.stringify(bundleId)}); url.isNil() ? "" : url.path.js`;
  const result = spawnSync("osascript", ["-l", "JavaScript", "-e", script], { encoding: "utf8", timeout: 3_000 });
  return result.status === 0 && result.stdout.trim().endsWith(".app") ? result.stdout.trim() : null;
}

/** The registry and LaunchServices take a process each, so each answer is read once per host; files are checked every time. */
export function chromeHost(options: { dataDir: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; arch?: string }): ChromeHost {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const answers = new Map<string, string | null>();
  const once = (key: string, read: () => string | null) => {
    if (!answers.has(key)) answers.set(key, read());
    return answers.get(key)!;
  };
  return {
    platform,
    arch: options.arch ?? process.arch,
    env,
    dataDir: options.dataDir,
    home: (platform === "win32" ? env.USERPROFILE : env.HOME) || homedir(),
    exists: existsSync,
    list: (directory) => { try { return readdirSync(directory); } catch { return []; } },
    registryValue: (key, name) => platform !== "win32" ? null : once(`value\0${key}\0${name ?? ""}`, () => {
      const output = registryQuery([key, ...(name ? ["/v", name] : ["/ve"])]);
      return output === null ? null : registryData(output, name);
    }),
    registryKeyExists: (key) => platform === "win32" && once(`key\0${key}`, () => registryQuery([key]) === null ? null : "") !== null,
    appForBundleId: (bundleId) => platform === "darwin" ? once(`app\0${bundleId}`, () => launchServicesApp(bundleId)) : null,
  };
}
