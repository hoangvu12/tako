import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping dictation in the whole app: set TAKO_UI_E2E=1 for isolated browser qualification");

const MIC = "[data-voice-mic]";
const TIP = "[role=tooltip]:popover-open";
const VOICE_SETTINGS = "[data-settings-sheet] #settings-panel-voice";
const LONGER_THAN_A_TIP_TAKES_TO_SHOW_MS = 900;
const AWAY_FROM_THE_BOX = { x: 640, y: 300 };
const wayToSettings = (trouble: string) => `[data-dictation-trouble="${trouble}"] [data-open-voice-settings]`;

(enabled ? describe : describe.skip)("dictation in the whole app, pressed with a real mouse and real keys", () => {
  let fixture: VerificationServer;
  let preview: MountedPreview;
  let tab: GalleryTab;
  let api: ReturnType<typeof fixtureApi>;
  let starter: { id: string };
  const errors: string[] = [];

  beforeAll(async () => {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer(process.env);
    api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    starter = bots.find((bot: { hidden?: boolean }) => !bot.hidden);
    await api("PATCH", `/api/bots/${starter.id}`, { welcomed: true });
    preview = await mountPreview(fixture, { entry: "/scripts/testing/dictation-app-preview.tsx", route: "/__dictation-app.html", title: "Dictation in the whole app", logLevel: "warn", hmr: false });
    tab = await openGalleryTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, NOTICES);
    tab.on((method, params) => {
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    await tab.request("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  }, 240_000);

  afterAll(async () => {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  });

  const isShown = (selector: string) => tab.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  const middleOf = (selector: string): Promise<{ x: number; y: number }> =>
    tab.evaluate(`(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  const moveTheMouseTo = (at: { x: number; y: number }) => tab.request("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
  const pressTheMouseAt = async (at: { x: number; y: number }) => {
    await tab.request("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 });
    await tab.request("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 });
  };
  const pressWithTheMouse = async (selector: string) => {
    const at = await middleOf(selector);
    await moveTheMouseTo(at);
    await pressTheMouseAt(at);
  };
  const key = async (name: string, code: number, text?: string) => {
    await tab.request("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
    await tab.request("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
  };
  const pressWithEnter = async (selector: string) => {
    await tab.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await key("Enter", 13, "\r");
  };
  const mic = () => tab.evaluate(`document.querySelector("${MIC}").dataset.voiceMic`);
  const take = (does: string) => tab.evaluate(`window.dictation.take().${does}; true`);
  const openTheChat = async () => {
    await tab.request("Page.navigate", { url: preview.previewUrl });
    await expect.poll(() => isShown(`[data-sidebar-bot-row="${starter.id}"]`), { timeout: 60_000 }).toBe(true);
    await tab.evaluate(`document.querySelector('[data-sidebar-bot-row="${starter.id}"]').click()`);
    await expect.poll(() => isShown(MIC), { timeout: 30_000 }).toBe(true);
  };

  it("opens Settings at Voice from the trouble line's button", async () => {
    const opensVoiceSettings = async (how: string, trouble: string, press: (selector: string) => Promise<void>) => {
      await expect.poll(() => isShown(wayToSettings(trouble)), { message: `the line, before ${how}` }).toBe(true);
      await press(wayToSettings(trouble));
      await expect.poll(() => isShown(VOICE_SETTINGS), { message: how, timeout: 15_000 }).toBe(true);
      expect(await isShown("[data-dictation-trouble]"), `${how}: the line leaves`).toBe(false);
      await key("Escape", 27);
      await expect.poll(() => isShown("[data-settings-sheet]"), { message: `Settings closing after ${how}` }).toBe(false);
    };
    const serviceRefusesTheKey = async () => {
      await expect.poll(async () => {
        if (await mic() === "start") await pressWithTheMouse(MIC);
        return mic();
      }, { message: "a take starting", timeout: 15_000 }).toBe("busy");
      await take(`failed("refused")`);
    };

    await openTheChat();
    await pressWithTheMouse(MIC);
    await opensVoiceSettings("the mouse on Open Voice settings", "nothing-set-up", pressWithTheMouse);
    await pressWithTheMouse(MIC);
    await opensVoiceSettings("Enter on Open Voice settings", "nothing-set-up", pressWithEnter);

    await api("PATCH", "/api/voice/settings", { dictationHears: { from: "deepgram" } });
    await serviceRefusesTheKey();
    await opensVoiceSettings("the mouse on Check the key", "refused", pressWithTheMouse);
    await serviceRefusesTheKey();
    await opensVoiceSettings("Enter on Check the key", "refused", pressWithEnter);
    expect(errors).toEqual([]);
  }, 120_000);

  it("keeps the microphone's tip away after a press, until the mouse has left and come back", async () => {
    const tip = () => tab.evaluate(`document.querySelector("${TIP}")?.ariaLabel ?? null`);
    const noTipWhileTheMouseRests = async (when: string) => {
      await expect.poll(tip, { message: `${when}: the tip leaves` }).toBeNull();
      await new Promise((done) => setTimeout(done, LONGER_THAN_A_TIP_TAKES_TO_SHOW_MS));
      expect(await tip(), `${when}: no tip comes back`).toBeNull();
    };

    await api("PATCH", "/api/voice/settings", { dictationHears: { from: "deepgram" } });
    await openTheChat();
    const onTheMic = await middleOf(MIC);
    await moveTheMouseTo(AWAY_FROM_THE_BOX);
    await moveTheMouseTo(onTheMic);
    await expect.poll(tip, { message: "the tip of the resting microphone" }).toContain("Dictate");

    await pressTheMouseAt(onTheMic);
    await expect.poll(mic).toBe("busy");
    await take("microphoneLive()");
    await take(`words("Book", "now")`);
    await expect.poll(mic).toBe("stop");
    await noTipWhileTheMouseRests("listening");

    await pressTheMouseAt(onTheMic);
    await expect.poll(mic).toBe("busy");
    await noTipWhileTheMouseRests("the last words");

    await moveTheMouseTo(AWAY_FROM_THE_BOX);
    await moveTheMouseTo(onTheMic);
    await expect.poll(tip, { message: "the tip after the mouse came back" }).toBe("Transcribing…");
    await moveTheMouseTo(AWAY_FROM_THE_BOX);
    await expect.poll(tip, { message: "the tip after the mouse left" }).toBeNull();
    expect(errors).toEqual([]);
  }, 120_000);
});
