// Chrome's command line for the Chrome Tako starts itself, headless, to print and to read what it reports about itself.

import { userInfo } from "node:os";

import { credentialStoreFlags, gateChromeFlags } from "../egress/gate.ts";

export type HostKind = "desktop" | "container";

export interface ChromeFlagsInput {
  userDataDir: string;
  host: HostKind;
  platform?: NodeJS.Platform;
  /** The port of this browser's egress gate on 127.0.0.1. */
  egressPort?: number;
  /** Chrome's headless shell (seen in 153) otherwise rounds letter widths to a screen's pixels, which moves words and line breaks on paper. */
  forPaper?: boolean;
  /** False only when an operator explicitly turned Chrome's sandbox off. */
  sandbox?: boolean;
}

export function chromeArgs(input: ChromeFlagsInput): string[] {
  const platform = input.platform ?? process.platform;
  const args = [
    "--remote-debugging-pipe",
    `--user-data-dir=${input.userDataDir}`,
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,863",
    "--screen-info={1920x1080 devicePixelRatio=1}",
  ];
  if (input.egressPort !== undefined) {
    if (!Number.isInteger(input.egressPort) || input.egressPort < 1 || input.egressPort > 65_535) throw new Error("The browser only goes through Tako's own local gate.");
    args.push(...gateChromeFlags(input.egressPort, platform));
  } else {
    args.push(...credentialStoreFlags(platform));
  }
  // Chrome for Testing 155 keeps a --top-chrome-webui renderer for the omnibox popups and the WebUI reload button, which
  // headless never shows: about 50 MB per browser.
  args.push("--mute-audio", "--disable-features=WebUIOmniboxPopup,WebUIOmniboxAimPopup,WebUIReloadButton");
  if (input.forPaper) args.push("--font-render-hinting=none");
  if (input.host === "container") args.push("--disk-cache-size=52428800", "--disable-dev-shm-usage");
  if (input.sandbox === false) args.push("--no-sandbox");
  args.push("about:blank");
  return args;
}

/** The account's own home, from the user database rather than HOME, which a test or a wrapper may have pointed elsewhere. */
function accountHome(): string | null {
  try {
    return userInfo().homedir || null;
  } catch {
    return null;
  }
}

/** Chrome keeps per-user state under the home directory, so it always gets the account's real one, never a temporary HOME. */
export function chromeEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const home = accountHome();
  if (!home) return { ...base };
  return { ...base, HOME: home, ...(process.platform === "win32" ? { USERPROFILE: home } : {}) };
}
