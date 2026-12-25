import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
const COMPOSER = `document.querySelector('[data-tour="composer"] textarea')`;

(enabled ? it : it.skip)("holds Send until the message is in, and opens Connect an AI with nothing running", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_REPLIES: JSON.stringify([["Sure."]]) });
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    for (const bot of bots.filter((bot: { defaultBot?: unknown }) => bot.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    preview = await mountPreview(fixture, { entry: "/scripts/testing/connect-send-feel-preview.tsx", route: "/__connect-send.html", title: "Feel", logLevel: "warn", hmr: false });
    tab = await openGalleryTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, NOTICES);
    const { request, evaluate } = tab;
    const errors: string[] = [];
    tab.on((method, params) => {
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    const button = () => evaluate(`(() => {
      const send = document.querySelector("[data-composer-send]");
      return send ? send.disabled ? "Send, off" : "Send" : document.querySelector("[data-voice-mic]") ? "voice" : "none";
    })()`);

    await request("Page.navigate", { url: `${preview.previewUrl}?view=send` });
    await expect.poll(() => evaluate(`Boolean(${COMPOSER})`), { timeout: 60_000 }).toBe(true);
    await evaluate(`${COMPOSER}.focus()`);
    await request("Input.insertText", { text: "Hello there" });
    await expect.poll(button).toBe("Send");
    await request("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await request("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await expect.poll(() => evaluate("window.__sendIsHeld")).toBe(true);
    await expect.poll(button).toBe("Send, off");
    await evaluate("window.__letSendGo()");
    await expect.poll(button).toBe("voice");
    expect(await evaluate(`[...document.querySelectorAll("[data-message-row]")].some((row) => row.textContent.includes("Hello there"))`)).toBe(true);

    await request("Page.navigate", { url: `${preview.previewUrl}?view=connect` });
    await expect.poll(() => evaluate(`typeof window.__open === "function"`), { timeout: 60_000 }).toBe(true);
    await evaluate("window.__open(true)");
    await expect.poll(() => evaluate(`document.querySelectorAll("[data-connect-ai] button[data-funnel-ai]").length`)).toBeGreaterThan(0);
    expect(await evaluate(`({
      pressed: document.querySelectorAll('[data-connect-ai] button[data-funnel-ai][aria-pressed="true"]').length,
      connecting: document.querySelectorAll("[data-connect-ai] :is([data-funnel-ai-connect], [data-connect-stage])").length,
    })`)).toEqual({ pressed: 0, connecting: 0 });
    await evaluate(`document.querySelector('[data-connect-ai] button[aria-label="Close"]').click()`);
    await expect.poll(() => evaluate(`Boolean(document.querySelector("[data-connect-ai]"))`)).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  }
}, 180_000);
