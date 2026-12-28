import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { runnerImport } from "vite";

import { buildApp, PAST_ONBOARDING_STORAGE } from "../../bench-common.ts";
import { MOUSE_POINTER, NO_SCROLLBARS, openChromeTab, seeNotices } from "../chat-gallery/cdp.ts";
import { ensureUiBrowser } from "../control-tako-ui.ts";
import { REPO_ROOT } from "../preview-fixture.ts";
import { measureWith, type Measure } from "./measure.ts";
import type { Workspace } from "./workspace.ts";

const WINDOW = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };
const START_MS = 60_000;

export interface OpenedApp { measure: Measure; reload(): Promise<void>; close(): Promise<void> }

async function noticesOfThePage(): Promise<readonly string[]> {
  const web = join(REPO_ROOT, "apps", "web", "src");
  const { module } = await runnerImport<{ NOTICES: readonly string[] }>(join(web, "lib", "notices.ts"), { configFile: false, resolve: { alias: { "@": web } }, logLevel: "error" });
  return module.NOTICES;
}

export const buildPage = async (dist: string): Promise<void> => buildApp(join(REPO_ROOT, "apps", "web", "vite.config.ts"), dist);

export async function chromeToUse(): Promise<string> {
  const chrome = process.env.TAKO_CDP_CHROME || (await ensureUiBrowser()).chrome;
  if (!chrome) throw new Error("no Chrome: name one in TAKO_CDP_CHROME");
  return chrome;
}

export async function openApp({ workspace: { url, opens, shorten }, chrome, slowMs }: { workspace: Workspace; chrome: string; slowMs: number }): Promise<OpenedApp> {
  const profile = mkdtempSync(join(tmpdir(), "tako-open-twice-chrome-"));
  const tab = await openChromeTab(chrome, join(profile, "chrome"), profile, [NO_SCROLLBARS, MOUSE_POINTER]);
  const close = async () => { await tab.close(); rmSync(profile, { recursive: true, force: true }); };
  try {
    await seeNotices(tab, await noticesOfThePage());
    await tab.request("Page.addScriptToEvaluateOnNewDocument", { source: `try { for (const [key, value] of ${JSON.stringify(Object.entries(PAST_ONBOARDING_STORAGE))}) localStorage.setItem(key, value); } catch {}` });
    await tab.request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await tab.request("Emulation.setDeviceMetricsOverride", WINDOW);
    const measure = await measureWith(tab, { slowMs, shorten });
    await tab.request("Network.setBlockedURLs", { urls: ["https://*"] });
    const reload = async () => {
      await tab.request("Storage.clearDataForOrigin", { origin: url, storageTypes: "local_storage,indexeddb,cache_storage" });
      await tab.request("Page.navigate", { url });
      const row = `document.querySelector('[data-sidebar-bot-row="${opens.id}"]')`;
      const shown = async (what: string) => {
        for (const end = Date.now() + START_MS; !(await tab.evaluate(`Boolean(${what})`).catch(() => false)); await delay(100)) {
          if (Date.now() > end) throw new Error(`the app never showed ${what}: ${await tab.evaluate("document.body.innerText.slice(0, 300)")}`);
        }
      };
      await shown(`${row} && !document.querySelector("[data-boot-cover]")`);
      await tab.evaluate(`${row}.click()`);
      await shown(`document.querySelector("[data-tour=composer] textarea")`);
      await tab.evaluate("document.fonts.ready.then(() => true)");
    };
    return { measure, reload, close };
  } catch (error) {
    await close();
    throw error;
  }
}
