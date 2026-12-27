import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../control-tako.ts";
import { CHROME_PATH, openHeadlessChrome } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the message box hint e2e: no Chrome at TAKO_CDP_CHROME");
const shots = process.env.TAKO_COMPOSER_HINT_SHOTS;
const FIELD = '[data-tour="composer"] textarea';

(enabled ? it : it.skip)("shortens the message box's hint while an approval waits when the window is too narrow for the long one", async () => {
  const fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_PORTS: process.env.TAKO_TEST_PORTS ?? "19900-19990" });
  let ui: MountedPreview | undefined;
  const profile = mkdtempSync(join(tmpdir(), "tako-composer-hint-chrome-"));
  let page: Awaited<ReturnType<typeof openHeadlessChrome>> | undefined;
  try {
    const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
    await runControlTako(["new-bot", "--name", "Pepper", "--url", fixture.info.url]);
    await api("PATCH", "/api/config", { language: "en" });
    ui = await mountPreview(fixture, { entry: "/scripts/testing/chat-gallery-preview.tsx", route: "/__chat-gallery.html", title: "Message box hint", logLevel: "warn", hmr: false });
    page = await openHeadlessChrome(profile);
    const { send, evaluate } = page;
    const windowOf = (width: number) => send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: false });
    const hint = () => evaluate(`document.querySelector(${JSON.stringify(FIELD)})?.placeholder ?? null`) as Promise<string | null>;
    const shot = async (name: string) => { if (shots) writeFileSync(`${shots}-${name}.png`, await page!.capture()); };

    await windowOf(1100);
    await send("Page.navigate", { url: `${ui.previewUrl}?scenario=permission-stopped-long-reason&skin=grok-dark` });
    await expect.poll(hint, { timeout: 120_000, interval: 300 }).toBe("Answer the approval above");
    await shot("wide");

    await windowOf(330);
    await expect.poll(hint, { timeout: 20_000, interval: 200 }).toBe("Answer above");
    await evaluate(`document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 600)))`);
    await shot("narrow");

    await windowOf(1100);
    await expect.poll(hint, { timeout: 20_000, interval: 200 }).toBe("Answer the approval above");
  } finally {
    await page?.close();
    await ui?.close();
    await fixture.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 240_000);
