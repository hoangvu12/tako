/** What a bot's first call on the person's computer names, cleaned for a sentence they read. */
export interface YourComputerCall {
  /** The app's everyday name: "Chrome", "Safari", "Keynote". */
  app?: string;
  /** A host name only, never a path or query: "calendar.google.com". */
  site?: string;
}

const COMPUTER_QUESTION = {
  "approval.computer.line": "{name} wants to use {computer}",
  "approval.computer.detail": "It sees the screen and works in your apps and files.",
} as const;

export function computerQuestionText(name: string, computer: string): { title: string; subtitle: string } {
  return {
    title: COMPUTER_QUESTION["approval.computer.line"].replace("{name}", () => name).replace("{computer}", () => computer),
    subtitle: COMPUTER_QUESTION["approval.computer.detail"],
  };
}

export const YOUR_COMPUTER_TOOL = "use_your_computer";

/** A failed turn's line starts with this when the desktop app's own driver is not ready; the app adds the permission fix. */
export const THIS_COMPUTER_NOT_READY = "Tako can't use this computer yet: ";

/** A copy run from source drives this Mac through the separate CuaDriver app, so macOS lists the grants under its name;
 * apps/desktop/cua-gate.mjs writes "... required for CuaDriver; ..." when it waits for one. */
export const COMPUTER_HELPER_APP = "CuaDriver";

/** The app the person must turn on in System Settings for a reason that names missing grants. */
export function permissionHolder(reason: string): string {
  return reason.includes(`required for ${COMPUTER_HELPER_APP}`) ? COMPUTER_HELPER_APP : "Tako";
}

export function isThisComputerNotReady(line: string): boolean {
  return /^(?:Tako|Takodachi|dusk bot) can't use this computer yet/i.test(line);
}

/** A failed turn's line when the server it ran on was not started by the desktop app, so it was never handed this computer. */
export const THIS_COMPUTER_NOT_GRANTED =
  "Only the Tako app on this computer can let a bot use it. Open the app here, or let the bot work in its own browser or on a cloud desktop instead.";

const BROWSERS: Record<string, string> = {
  chrome: "Chrome", "google chrome": "Chrome", chromium: "Chromium", safari: "Safari", firefox: "Firefox",
  "mozilla firefox": "Firefox", edge: "Edge", "microsoft edge": "Edge", msedge: "Edge", brave: "Brave", "brave browser": "Brave",
  arc: "Arc", opera: "Opera", vivaldi: "Vivaldi",
};

const BUNDLES: Record<string, string> = {
  "com.google.chrome": "Chrome", "com.google.chrome.beta": "Chrome", "com.google.chrome.canary": "Chrome",
  "org.chromium.chromium": "Chromium", "com.apple.safari": "Safari", "com.apple.safaritechnologypreview": "Safari",
  "org.mozilla.firefox": "Firefox", "com.microsoft.edgemac": "Edge", "com.brave.browser": "Brave",
  "company.thebrowser.browser": "Arc", "com.operasoftware.opera": "Opera", "com.vivaldi.vivaldi": "Vivaldi",
};

/** An app name a person would recognise, or nothing: at most three words of letters, digits and a few joiners, so a
 * bot cannot write a sentence of its own into the question. */
export function cleanAppName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim().replace(/\.(?:app|exe)$/i, "");
  if (!name || name.length > 28 || name.split(" ").length > 3 || !/^[\p{L}\p{N}](?:[\p{L}\p{N}&'+-]| (?! ))*$/u.test(name)) return undefined;
  return BROWSERS[name.toLowerCase()] ?? name;
}

/** A bare host name, without "www.", or nothing: never a path, a query, a port or anything a page could fill with words. */
export function cleanSiteName(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 253) return undefined;
  const host = value.trim().toLowerCase().replace(/^www\./, "");
  return /^(?=.{1,100}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : undefined;
}

function siteOf(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? cleanSiteName(parsed.hostname) : undefined;
  } catch {
    return undefined;
  }
}

function appOfBundle(bundle: unknown): string | undefined {
  if (typeof bundle !== "string") return undefined;
  const known = BUNDLES[bundle.trim().toLowerCase()];
  if (known) return known;
  const last = bundle.trim().split(".").pop() ?? "";
  return /^[A-Za-z][A-Za-z0-9]{1,30}$/.test(last) ? cleanAppName(last.charAt(0).toUpperCase() + last.slice(1)) : undefined;
}

/** From one MCP tools/call frame, what it would open: launch_app's app and first web address, or a page it navigates to. */
export function describeComputerCall(frame: unknown): YourComputerCall {
  const params = (frame as { params?: { name?: unknown; arguments?: Record<string, unknown> } } | null)?.params;
  const args = params?.arguments;
  if (!args || typeof args !== "object") return {};
  const app = params?.name === "launch_app" ? appOfBundle(args.bundle_id) ?? cleanAppName(args.name) : undefined;
  const urls = Array.isArray(args.urls) ? args.urls : [];
  const site = urls.map(siteOf).find(Boolean) ?? siteOf(args.url);
  return { ...(app ? { app } : {}), ...(site ? { site } : {}) };
}
