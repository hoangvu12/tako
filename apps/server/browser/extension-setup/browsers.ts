import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { registryValues } from "./registry.ts";

export type BrowserName = "chrome" | "edge" | "brave";

export interface StableBrowser {
  name: BrowserName;
  called: string;
  program: string;
  extensionsPage: string;
  hostsKey: string;
}

interface WindowsBrowser {
  called: string;
  program: string;
  profiles: string;
  extensionsPage: string;
  /** Where the browser looks up the programs its extensions may start. Brave on Windows reads Chrome's, not its own. */
  hostsKey: string;
  policies: string;
}

const CHROME_HOSTS = "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts";

export const WINDOWS_BROWSERS: Record<BrowserName, WindowsBrowser> = {
  chrome: { called: "Chrome", program: "\\Google\\Chrome\\Application\\chrome.exe", profiles: "Google\\Chrome\\User Data", extensionsPage: "chrome://extensions", hostsKey: CHROME_HOSTS, policies: "SOFTWARE\\Policies\\Google\\Chrome" },
  edge: { called: "Edge", program: "\\Microsoft\\Edge\\Application\\msedge.exe", profiles: "Microsoft\\Edge\\User Data", extensionsPage: "edge://extensions", hostsKey: "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts", policies: "SOFTWARE\\Policies\\Microsoft\\Edge" },
  brave: { called: "Brave", program: "\\BraveSoftware\\Brave-Browser\\Application\\brave.exe", profiles: "BraveSoftware\\Brave-Browser\\User Data", extensionsPage: "brave://extensions", hostsKey: CHROME_HOSTS, policies: "SOFTWARE\\Policies\\BraveSoftware\\Brave" },
};

/** Not a beta or developer build: those keep their profiles elsewhere. */
export function stableBrowser(program: string): StableBrowser | null {
  const name = (Object.keys(WINDOWS_BROWSERS) as BrowserName[]).find((one) => program.toLowerCase().endsWith(WINDOWS_BROWSERS[one].program.toLowerCase()));
  if (!name) return null;
  const { called, extensionsPage, hostsKey } = WINDOWS_BROWSERS[name];
  return { name, called, program, extensionsPage, hostsKey };
}

function blockedBySettings(json: string | undefined, extensionId: string): boolean {
  if (!json) return false;
  let settings: Record<string, { installation_mode?: string }>;
  try { settings = JSON.parse(json); } catch { return false; }
  const mode = settings[extensionId]?.installation_mode ?? settings["*"]?.installation_mode;
  return mode === "blocked" || mode === "removed";
}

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
    // Chromium keeps an empty entry for an extension that was removed.
    if (!settings?.path) continue;
    const reasons = [settings.disable_reasons ?? []].flat().filter((reason) => reason !== 0);
    if (reasons.includes(SWITCHED_OFF_BY_PERSON)) return "switched-off-by-person";
    return reasons.length > 0 || settings.state === 0 ? "off" : "on";
  }
  return "absent";
}

/** From the browser's own files, which it writes up to ten seconds late. */
export function extensionState(name: BrowserName, extensionId: string, env: NodeJS.ProcessEnv = process.env): ExtensionState {
  const root = join(env.LOCALAPPDATA ?? "", WINDOWS_BROWSERS[name].profiles);
  let profiles: string[];
  try { profiles = readdirSync(root).filter((folder) => folder === "Default" || folder.startsWith("Profile ")); } catch { return "absent"; }
  const states = profiles.map((profile) => stateIn(join(root, profile), extensionId));
  return (["on", "off", "switched-off-by-person"] as const).find((state) => states.includes(state)) ?? "absent";
}
