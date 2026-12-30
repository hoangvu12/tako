import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";
import { inject, onTestFinished } from "vite-plus/test";
import { onRedTell } from "./witness.ts";

const PICTURES = join(tmpdir(), "tako-red-pictures"), FINDS_WITHIN_MS = 10_000;

export async function openWindow(address: string): Promise<Page> {
  const chrome = await chromium.connect(inject("chrome"));
  onTestFinished(() => chrome.close());
  const page = await chrome.newPage({ viewport: { width: 1280, height: 800 }, locale: "en-US", timezoneId: "UTC" });
  page.setDefaultTimeout(FINDS_WITHIN_MS);
  const said: string[] = [];
  page.on("pageerror", ({ message }) => said.push(message));
  page.on("console", (message) => { if (message.type() === "error") said.push(message.text()); });
  onRedTell(async () => {
    if (page.isClosed()) return "The window was closed";
    const picture = join(PICTURES, `${randomUUID()}.png`);
    await page.screenshot({ path: picture });
    return `The window: ${picture}\n${said.join("\n")}`;
  });
  await page.goto(address);
  return page;
}

export async function shows(what: Locator): Promise<void> {
  await what.waitFor();
}
