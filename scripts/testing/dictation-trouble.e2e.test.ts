import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the dictation trouble line check: set TAKO_UI_E2E=1 for isolated browser qualification");

const MIC = "[data-voice-mic]";
const wayToSettings = (trouble: string) => `[data-dictation-trouble="${trouble}"] [data-open-voice-settings]`;
const VOICE_SETTINGS = "[data-settings-sheet] #settings-panel-voice";

(enabled ? it : it.skip)("opens Settings at Voice from the trouble line's button, pressed with the mouse and with Enter", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer(process.env);
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    const starter = bots.find((bot: { hidden?: boolean }) => !bot.hidden);
    await api("PATCH", `/api/bots/${starter.id}`, { welcomed: true });
    preview = await mountPreview(fixture, { entry: "/scripts/testing/dictation-app-preview.tsx", route: "/__dictation-app.html", title: "Dictation", logLevel: "warn", hmr: false });
    tab = await openGalleryTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, NOTICES);
    const { request, evaluate } = tab;
    const errors: string[] = [];
    tab.on((method, params) => {
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    const isShown = (selector: string) => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    const pressWithTheMouse = async (selector: string) => {
      const at = await evaluate(`(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
      await request("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
      await request("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 });
      await request("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 });
    };
    const key = async (name: string, code: number, text?: string) => {
      await request("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
      await request("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    };
    const pressWithEnter = async (selector: string) => {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await key("Enter", 13, "\r");
    };
    const opensVoiceSettings = async (how: string, trouble: string, press: (selector: string) => Promise<void>) => {
      await expect.poll(() => isShown(wayToSettings(trouble)), { message: `the line, before ${how}` }).toBe(true);
      await press(wayToSettings(trouble));
      await expect.poll(() => isShown(VOICE_SETTINGS), { message: how, timeout: 15_000 }).toBe(true);
      expect(await isShown("[data-dictation-trouble]"), `${how}: the line leaves`).toBe(false);
      await key("Escape", 27);
      await expect.poll(() => isShown("[data-settings-sheet]"), { message: `Settings closing after ${how}` }).toBe(false);
    };

    await request("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await request("Page.navigate", { url: preview.previewUrl });
    await expect.poll(() => isShown(`[data-sidebar-bot-row="${starter.id}"]`), { timeout: 60_000 }).toBe(true);
    await evaluate(`document.querySelector('[data-sidebar-bot-row="${starter.id}"]').click()`);
    await expect.poll(() => isShown(MIC), { timeout: 30_000 }).toBe(true);

    await pressWithTheMouse(MIC);
    await opensVoiceSettings("the mouse on Open Voice settings", "nothing-set-up", pressWithTheMouse);
    await pressWithTheMouse(MIC);
    await opensVoiceSettings("Enter on Open Voice settings", "nothing-set-up", pressWithEnter);

    await api("PATCH", "/api/voice/settings", { dictationService: "deepgram" });
    const mic = () => evaluate(`document.querySelector("${MIC}").dataset.voiceMic`);
    const serviceRefusesTheKey = async () => {
      await expect.poll(async () => {
        if (await mic() === "start") await pressWithTheMouse(MIC);
        return mic();
      }, { message: "a take starting", timeout: 15_000 }).toBe("busy");
      await evaluate(`window.dictation.take().failed("refused"); true`);
    };
    await serviceRefusesTheKey();
    await opensVoiceSettings("the mouse on Check the key", "refused", pressWithTheMouse);
    await serviceRefusesTheKey();
    await opensVoiceSettings("Enter on Check the key", "refused", pressWithEnter);
    expect(errors).toEqual([]);
  } finally {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  }
}, 300_000);
