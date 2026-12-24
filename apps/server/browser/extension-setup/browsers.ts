import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { registryDefault, registryValues } from "./registry.ts";

export type BrowserName = "chrome" | "edge" | "brave";

export interface InstalledBrowser {
  name: BrowserName;
  program: string;
  extensionsPage: string;
  hostsKey: string;
}

interface WindowsBrowser {
  program: string;
  folder: string;
  profiles: string;
  extensionsPage: string;
  /** Where the browser looks up the programs its extensions may start. Brave on Windows reads Chrome's, not its own. */
  hostsKey: string;
  policies: string;
}

const CHROME_HOSTS = "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts";

export const WINDOWS_BROWSERS: Record<BrowserName, WindowsBrowser> = {
  chrome: { program: "chrome.exe", folder: "Google\\Chrome\\Application", profiles: "Google\\Chrome\\User Data", extensionsPage: "chrome://extensions", hostsKey: CHROME_HOSTS, policies: "SOFTWARE\\Policies\\Google\\Chrome" },
  edge: { program: "msedge.exe", folder: "Microsoft\\Edge\\Application", profiles: "Microsoft\\Edge\\User Data", extensionsPage: "edge://extensions", hostsKey: "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts", policies: "SOFTWARE\\Policies\\Microsoft\\Edge" },
  brave: { program: "brave.exe", folder: "BraveSoftware\\Brave-Browser\\Application", profiles: "BraveSoftware\\Brave-Browser\\User Data", extensionsPage: "brave://extensions", hostsKey: CHROME_HOSTS, policies: "SOFTWARE\\Policies\\BraveSoftware\\Brave" },
};

export async function installedBrowser(name: BrowserName, env: NodeJS.ProcessEnv = process.env): Promise<InstalledBrowser | null> {
  if (process.platform !== "win32") return null;
  const { program, folder, extensionsPage, hostsKey } = WINDOWS_BROWSERS[name];
  const registered = await Promise.all(["HKLM", "HKCU"].map((hive) => registryDefault(`${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${program}`)));
  const usual = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].map((root) => root && join(root, folder, program));
  const found = [...registered.map((path) => path?.replace(/^"|"$/gu, "")), ...usual].find((path) => path && basename(path).toLowerCase() === program && existsSync(path));
  return found ? { name, program: found, extensionsPage, hostsKey } : null;
}

function blockedBySettings(json: string | undefined, extensionId: string): boolean {
  if (!json) return false;
  let settings: Record<string, { installation_mode?: string }>;
  try { settings = JSON.parse(json); } catch { return false; }
  const mode = settings[extensionId]?.installation_mode ?? settings["*"]?.installation_mode;
  return mode === "blocked" || mode === "removed";
}

/** The company rule that keeps an extension from being loaded from a folder, or null. */
export function blockingPolicy(policies: Map<string, string>, extensionId: string): string | null {
  const number = (name: string) => (policies.has(name) ? Number(policies.get(name)) : null);
  const list = (name: string) => [...policies].filter(([key]) => key.startsWith(`${name}\\`)).map(([, value]) => value);
  const developerMode = number("ExtensionDeveloperModeSettings");
  const blocked = list("ExtensionInstallBlocklist");
  const types = list("ExtensionAllowedTypes");
  if (developerMode === 1) return "ExtensionDeveloperModeSettings";
  if (developerMode === null && number("DeveloperToolsAvailability") === 2) return "DeveloperToolsAvailability";
  if ((blocked.includes("*") || blocked.includes(extensionId)) && !list("ExtensionInstallAllowlist").includes(extensionId)) return "ExtensionInstallBlocklist";
  if (blockedBySettings(policies.get("ExtensionSettings"), extensionId)) return "ExtensionSettings";
  if (types.length > 0 && !types.includes("extension")) return "ExtensionAllowedTypes";
  return null;
}

export async function policiesOf(name: BrowserName): Promise<Map<string, string>> {
  const [person, machine] = await Promise.all(["HKCU", "HKLM"].map((hive) => registryValues(`${hive}\\${WINDOWS_BROWSERS[name].policies}`)));
  return new Map([...person!, ...machine!]);
}

export type ExtensionState = "absent" | "on" | "off" | "switched-off-by-person";

const SWITCHED_OFF_BY_PERSON = 1;

function stateIn(profile: string, extensionId: string): ExtensionState {
  for (const file of ["Secure Preferences", "Preferences"]) {
    let settings: { path?: string; disable_reasons?: number | number[]; state?: number } | undefined;
    try { settings = JSON.parse(readFileSync(join(profile, file), "utf8")).extensions?.settings?.[extensionId]; } catch { continue; }
    // What's left after an extension was removed has no path.
    if (!settings?.path) continue;
    const reasons = [settings.disable_reasons ?? []].flat().filter((reason) => reason !== 0);
    if (reasons.includes(SWITCHED_OFF_BY_PERSON)) return "switched-off-by-person";
    return reasons.length > 0 || settings.state === 0 ? "off" : "on";
  }
  return "absent";
}

/** What the browser itself has on disk about the extension, over all its profiles. It writes that some seconds late. */
export function extensionState(name: BrowserName, extensionId: string, env: NodeJS.ProcessEnv = process.env): ExtensionState {
  const root = join(env.LOCALAPPDATA ?? "", WINDOWS_BROWSERS[name].profiles);
  let profiles: string[];
  try { profiles = readdirSync(root).filter((folder) => folder === "Default" || folder.startsWith("Profile ")); } catch { return "absent"; }
  const states = profiles.map((profile) => stateIn(join(root, profile), extensionId));
  return (["on", "off", "switched-off-by-person"] as const).find((state) => states.includes(state)) ?? "absent";
}
