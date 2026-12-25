import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the stop check: set TAKO_UI_E2E=1 for isolated browser qualification");

const PARTS = [
  "Cheese begins as milk, warm from the morning, and a little culture to wake it up.",
  "Then rennet sets it, the curd is cut, and the whey runs off like a quiet river through the cloth while the cheesemaker waits.",
  "Pressed into moulds, salted and turned each day, it rests in a cool cave for months while the rind grows and the flavour deepens slowly.",
  "By winter the wheel is ready, sharp and nutty, and it was worth every one of those long patient days.",
];
const oneSpace = (text: string) => text.replace(/\s+/g, " ").trim();
const STOP = "[data-composer-stop]";
const SHOWN = `[...document.querySelectorAll("[data-message-row].items-start")].map((row) => row.textContent)`;

type Message = { role: string; kind: string; text?: string };

(enabled ? it : it.skip)("stops while the server has yet to hear of it, and lets nothing of the stopped turn in after", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_REPLIES: JSON.stringify([PARTS, PARTS.toReversed()]), FAKE_CLAUDE_STREAM_CADENCE: "3:30" });
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en", features: { advancedMode: true } });
    const visible = async () => (await api("GET", "/api/bots?messages=200")).bots.find((bot: { hidden?: boolean }) => !bot.hidden);
    await api("PATCH", `/api/bots/${(await visible()).id}`, { welcomed: true });
    preview = await mountPreview(fixture, { entry: "/scripts/testing/stop-feel-preview.tsx", route: "/__stop-feel.html", title: "Stop", logLevel: "warn", hmr: false });
    tab = await openGalleryTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, NOTICES);
    const { request, evaluate } = tab;
    const errors: string[] = [];
    tab.on((method, params) => {
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    const shown = () => evaluate(SHOWN) as Promise<string[]>;
    const stopIsOffered = () => evaluate(`Boolean(document.querySelector("${STOP}"))`);

    await request("Page.navigate", { url: preview.previewUrl });
    await expect.poll(() => evaluate(`Boolean(document.querySelector("textarea"))`), { timeout: 60_000 }).toBe(true);
    const written = async () => ((await visible()).messages as Message[]).filter((message) => message.role === "bot" && message.kind === "text" && message.text?.trim()).map((message) => oneSpace(message.text!));
    const stopDuringThePart = async (part: string) => {
      await evaluate(`document.querySelector("textarea").focus()`);
      await request("Input.insertText", { text: "Tell me how cheese is made" });
      await request("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await request("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await expect.poll(async () => (await shown()).at(-1), { timeout: 30_000 }).toContain(part.slice(0, 20));
      expect(await stopIsOffered()).toBe(true);
      await evaluate(`window.__stopIsHeld = false; document.querySelector("${STOP}").click()`);
      await expect.poll(stopIsOffered).toBe(false);
      await expect.poll(() => evaluate("window.__stopIsHeld")).toBe(true);
      await expect.poll(() => evaluate(`Boolean(document.querySelector(".turn-presence > div"))`)).toBe(false);
      return shown();
    };
    const letStopGo = async () => {
      await evaluate("window.__letStopGo()");
      await expect.poll(async () => (await visible()).busy).toBe(false);
    };

    const atLateStop = await stopDuringThePart(PARTS[1]!);
    await expect.poll(async () => (await written()).at(-1), { timeout: 30_000 }).toBe(PARTS[2]);
    await letStopGo();
    expect(await shown()).toEqual(atLateStop);

    const atStop = await stopDuringThePart(PARTS[2]!);
    await letStopGo();
    expect(await shown()).toEqual(atStop);
    expect(oneSpace(atStop.at(-1)!)).toContain((await written()).at(-1));
    expect(errors).toEqual([]);
  } finally {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  }
}, 180_000);
