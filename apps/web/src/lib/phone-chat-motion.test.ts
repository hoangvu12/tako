// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { PHONE_CHAT_MOTION, applyPhoneChatMotion, phoneChatMotionVars } from "./phone-chat-motion";
import { cssBezier } from "./motion-speed";
import { REPLY_GROW, REPLY_GROW_FROM, growFromMascot } from "@/components/organisms/chat/bubble-entrance";

const here = dirname(fileURLToPath(import.meta.url));
afterEach(() => { delete document.documentElement.dataset.mobileApp; vi.restoreAllMocks(); });

function bubble(): { el: HTMLElement; played: { keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] } {
  const played: { keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] = [];
  const el = document.createElement("div");
  el.animate = ((keyframes: Keyframe[], options: KeyframeAnimationOptions) => { played.push({ keyframes, options }); return {} as Animation; }) as unknown as HTMLElement["animate"];
  return { el, played };
}

describe("the phone chat's measured receive side", () => {
  it("fades a reply in where it rests on the phone, on the measured word fade", () => {
    document.documentElement.dataset.mobileApp = "ios";
    const { el, played } = bubble();
    growFromMascot(el, false);
    expect(played).toEqual([{ keyframes: [{ opacity: 0 }, { opacity: 1 }], options: { duration: 415, easing: cssBezier(PHONE_CHAT_MOTION.words.curve) } }]);
  });

  it("keeps the desktop's reply growing out of the mascot", () => {
    const { el, played } = bubble();
    growFromMascot(el, false);
    expect(played).toEqual([{ keyframes: [{ opacity: 0, transform: `scale(${REPLY_GROW_FROM})` }, { opacity: 1, transform: "scale(1)" }], options: REPLY_GROW }]);
  });

  it("gives the stylesheet its values and the stylesheet reads them on the phone only", () => {
    const root = document.createElement("div");
    applyPhoneChatMotion(root);
    for (const [name, value] of Object.entries(phoneChatMotionVars())) expect(root.style.getPropertyValue(name)).toBe(value);
    expect(phoneChatMotionVars()["--phone-waiting-in"]).toBe("326ms");
    const css = readFileSync(join(here, "../mobile/css/messages.css"), "utf8");
    for (const name of Object.keys(phoneChatMotionVars())) expect(css, name).toContain(`var(${name})`);
  });
});
