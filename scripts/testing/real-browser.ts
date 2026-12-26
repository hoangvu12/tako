import { userInfo } from "node:os";

import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { ChromeLauncher } from "../../apps/server/browser/chrome/launcher.ts";
import { chromeHost, installedGoogleChrome, isHeadlessShell } from "../../apps/server/browser/chrome/resolve.ts";
import { ensureUiBrowser, UI_TOOLS_DIR } from "./control-tako-ui.ts";

const home = userInfo().homedir;
const machineEnv = { ...process.env, HOME: home, USERPROFILE: home };

/** What Tako would run here for its own engine, read without starting anything. */
function chromeTakoPicks(out: string): string | null {
  const plan = new ChromeLauncher({ dataDir: out, env: machineEnv, engine: () => ({ managed: true }), log: () => {} }).plan();
  return plan.kind === "chrome" ? plan.chrome.path : null;
}

/** The agent-browser and the full Chrome this machine would use. */
export async function realBrowser(out: string): Promise<{ engine: string; chrome: string }> {
  const picked = process.env.TAKO_CHROME_PATH?.trim() || chromeTakoPicks(out);
  const engine = picked ? resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }) : null;
  const browser = engine ? { binary: engine, chrome: picked } : await ensureUiBrowser(process.env, () => {}, UI_TOOLS_DIR);
  const chrome = picked || browser.chrome || installedGoogleChrome(chromeHost({ dataDir: out, env: machineEnv }));
  if (!chrome || isHeadlessShell(chrome)) throw new Error(`a full Chrome is needed, not ${chrome ?? "nothing"}: set TAKO_CHROME_PATH`);
  console.log(`agent-browser ${browser.binary}, Chrome ${chrome}`);
  return { engine: browser.binary, chrome };
}
