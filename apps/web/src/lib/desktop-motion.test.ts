import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { MENU_MOTION_MS } from "@/components/molecules/MenuMotion";
import { applyDesktopMotion, DESKTOP_MOTION, DESKTOP_MOTIONS, desktopMotionVars } from "./desktop-motion";
import { SWAP, swapMotion } from "./motion-presets";
import { pacedMs } from "./motion-speed";

function fakeRoot(dataset: Record<string, string> = {}) {
  const props: Record<string, string> = {};
  return { root: { dataset, style: { setProperty: (name: string, value: string) => { props[name] = value; } } } as unknown as HTMLElement, props };
}

describe("desktop motion", () => {
  it("leaves the root alone at A and on the phone", () => {
    const desk = fakeRoot();
    applyDesktopMotion(desk.root, DESKTOP_MOTIONS.a);
    expect(desk.root.dataset).toEqual({});
    expect(desk.props).toEqual({});
    const phone = fakeRoot({ mobileApp: "ios" });
    applyDesktopMotion(phone.root, DESKTOP_MOTIONS.c);
    expect(phone.root.dataset).toEqual({ mobileApp: "ios" });
    expect(phone.props).toEqual({});
  });

  it("marks the root and sets every value the stylesheet reads at a pick past A", () => {
    const { root, props } = fakeRoot();
    applyDesktopMotion(root, DESKTOP_MOTIONS.c);
    expect(root.dataset).toEqual({ desktopMotion: "c" });
    const css = readFileSync(new URL("../styles/desktop-motion.css", import.meta.url), "utf8");
    const read = new Set(css.match(/--dm-[a-z-]+/g));
    for (const name of read) expect(props, name).toHaveProperty(name);
    expect(desktopMotionVars(DESKTOP_MOTIONS.b)["--dm-menu-ms"]).toBe(`${pacedMs(110)}ms`);
  });

  it("plays every dialog exit inside the time a closing overlay stays mounted", () => {
    for (const pick of Object.values(DESKTOP_MOTIONS)) {
      if (pick.pick !== "a") expect(pacedMs(pick.dialog.leave.ms)).toBeLessThanOrEqual(MENU_MOTION_MS);
    }
  });

  it("keeps the shipped swap at A", () => {
    expect(swapMotion(DESKTOP_MOTIONS.a)).toEqual({ initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } } });
    expect(SWAP).toEqual(swapMotion(DESKTOP_MOTION));
  });
});
