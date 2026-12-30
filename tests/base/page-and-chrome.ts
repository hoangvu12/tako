import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
import type { TestProject } from "vite-plus/test/node";

declare module "vite-plus/test" {
  interface ProvidedContext { pageFolder: string; chrome: string }
}

export default async function pageAndChrome({ provide }: TestProject): Promise<() => Promise<void>> {
  const folder = mkdtempSync(join(tmpdir(), "tako-page-"));
  const builtBefore = process.env.TAKO_TEST_PAGE_FOLDER;
  const [chrome] = await Promise.all([
    chromium.launchServer({ channel: "chrome" }),
    builtBefore ? undefined : promisify(execFile)("vp", ["build", "--config", "vite.config.ts", "--outDir", folder]),
  ]);
  provide("pageFolder", builtBefore ?? folder);
  provide("chrome", chrome.wsEndpoint());
  return async () => {
    await chrome.close();
    rmSync(folder, { recursive: true, force: true });
  };
}
