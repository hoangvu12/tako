// Production UI and browser installability, in an owned disposable profile.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako, type VerificationServer } from "../control-tako.ts";
import { openChromeTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const enabled = process.env.TAKO_UI_E2E === "1";
const build = process.env.TAKO_WEB_APP_BUILD || join(root, "dist");
if (!enabled) console.log("skipping web app UI: build the UI and set TAKO_UI_E2E=1 for browser qualification");

(enabled ? it : it.skip)("qualifies the served phone web app and keeps controls inside safe areas", async () => {
  if (!existsSync(join(build, "index.html"))) throw new Error("Run pnpm build before TAKO_UI_E2E=1 web-app qualification");
  let fixture: VerificationServer | undefined;
  let tab: GalleryTab | undefined;
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("This recipe needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, [], build);
    const { url, dataDir, logPath } = fixture.info;
    const { bot } = await runControlTako(["new-bot", "--name", "Pepper", "--url", url]) as { bot: { id: string; activeTaskId: string } };
    tab = await openChromeTab(tools.chrome, join(dataDir, "chrome"), dataDir, []);
    const { request, evaluate } = tab;
    await request("Page.addScriptToEvaluateOnNewDocument", { source: "localStorage.setItem('tako-email-gate','skipped');localStorage.setItem('grok-move-2026-11','1');" });
    await request("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await request("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await request("Page.navigate", { url });
    await expect.poll(() => evaluate("document.querySelector('textarea[aria-label^=\"Message\"]') !== null"), { timeout: 20_000 }).toBe(true);
    // iOS automatically zooms small form text on focus, leaving a standalone
    // window shifted after the keyboard closes. Keep the mention mirror aligned.
    const touchText = await evaluate(`(() => {
      const input = document.querySelector('textarea[aria-label^="Message"]');
      return { input: parseFloat(getComputedStyle(input).fontSize),
        mirror: parseFloat(getComputedStyle(document.querySelector('.mention-editor-mirror')).fontSize) };
    })()`);
    expect(touchText.input).toBeGreaterThanOrEqual(16);
    expect(touchText.mirror).toBe(touchText.input);
    const parsed = await request("Page.getAppManifest");
    expect(parsed.url).toBe(`${url}/manifest.webmanifest`);
    expect(parsed.errors).toEqual([]);
    const installability = await request("Page.getInstallabilityErrors");
    expect(installability.installabilityErrors).toEqual([]);
    for (const [width, height, insets] of [[390, 844, { top: 44, bottom: 34, left: 0, right: 0 }],
      [844, 390, { top: 0, bottom: 21, left: 44, right: 44 }]] as const) {
      await request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      await request("Emulation.setSafeAreaInsetsOverride", { insets });
      const box = await evaluate(`(() => { const root=document.getElementById('root').getBoundingClientRect();
        const input=document.querySelector('textarea[aria-label^="Message"]').getBoundingClientRect();
        return {overflow:document.documentElement.scrollWidth>innerWidth, top:input.top, bottom:input.bottom, left:input.left, right:input.right, height:root.height}; })()`);
      expect(box.overflow).toBe(false);
      expect(box.top).toBeGreaterThanOrEqual(insets.top);
      expect(box.bottom).toBeLessThanOrEqual(height - insets.bottom);
      expect(box.left).toBeGreaterThanOrEqual(insets.left);
      expect(box.right).toBeLessThanOrEqual(width - insets.right);
      const shot = await request("Page.captureScreenshot", { format: "png" });
      writeFileSync(`${logPath}.web-app-${width}.png`, Buffer.from(shot.data, "base64"));
    }
    await evaluate("document.querySelector('textarea[aria-label^=\"Message\"]').focus()");
    await request("Input.insertText", { text: "Phone web app fixture message" });
    await request("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await request("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    const settled = await runControlTako(["wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "25", "--url", url]) as { status: string };
    expect(settled.status).toBe("settled");
    await expect.poll(() => evaluate("document.body.textContent.includes('Phone web app fixture message')"), { timeout: 15_000 }).toBe(true);
    await request("Page.reload");
    await expect.poll(() => evaluate("document.body.textContent.includes('Phone web app fixture message')"), { timeout: 15_000 }).toBe(true);
    const messages = await fetch(`${url}/api/threads/${bot.activeTaskId}/messages?limit=50`).then(r => r.json());
    expect(messages.messages.filter((message: { role: string; text: string }) => message.role === "user" && message.text === "Phone web app fixture message")).toHaveLength(1);
    expect(await evaluate("caches.keys()" )).toEqual([]);
    expect(await evaluate("navigator.serviceWorker.getRegistrations().then(items=>items.length)")).toBe(0);
    writeFileSync(`${logPath}.web-app.json`, JSON.stringify({ installability, platform: process.platform }, null, 2));
    console.log(`Web app evidence: ${logPath}.web-app.json`);
  } finally {
    await tab?.close();
    await fixture?.close();
  }
}, 660_000);
