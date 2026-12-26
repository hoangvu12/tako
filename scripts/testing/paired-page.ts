import assert from "node:assert/strict";
import type { fixtureApi } from "./preview-fixture.ts";

export async function launchPlaywright(): Promise<any> {
  const { chromium } = await import(process.env.TAKO_VERIFY_PLAYWRIGHT || "playwright");
  return chromium.launch({ headless: true, executablePath: process.env.TAKO_VERIFY_BROWSER_CHROME || undefined, args: ["--use-mock-keychain", "--password-store=basic"] });
}

export async function openPairedPage(browser: any, api: ReturnType<typeof fixtureApi>, previewUrl: string, height: number): Promise<{ page: any; errors: string[] }> {
  const pairing = await api("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
  const context = await browser.newContext({ viewport: { width: 1100, height } });
  const page = await context.newPage();
  const errors: string[] = [];
  // The preview's Vite client throws when its hot-reload socket drops across a page reload.
  page.on("pageerror", (error: Error) => { if (!error.stack?.includes("/@vite/client")) errors.push(error.message); });
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto(previewUrl);
  assert.equal(await page.evaluate(async (code: string) => (await fetch("/api/auth/pair", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, cookie: true, label: "Preview fixture" }) })).status, pairing.code), 200);
  await page.reload();
  return { page, errors };
}
