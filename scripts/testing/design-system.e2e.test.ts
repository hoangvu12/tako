import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { MOUSE_POINTER, NO_SCROLLBARS, openChromeTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { UI_E2E_ENABLED } from "./launched-ui.ts";
import { mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { WRONG_TOUCHES } from "./touch-areas.ts";

const PICTURES = process.env.TAKO_DESIGN_SYSTEM_PICTURES;
const LONGEST_PICTURE = 1800;
const NO_SERVER = { info: { url: "http://127.0.0.1:9" } };
const NAMED_ROLES = new Set(["button", "switch", "checkbox", "radio", "radiogroup", "tab", "tablist", "textbox", "slider", "progressbar", "meter"]);
const FORCED: Record<string, string[]> = { hover: ["hover"], active: ["hover", "active"], focus: ["focus", "focus-visible"] };
const VIEWS = [
  { name: "wide-light", skin: "grok", width: 1440, height: 1000, touch: false, contrast: false },
  { name: "wide-dark", skin: "grok-dark", width: 1440, height: 1000, touch: false, contrast: false },
  { name: "wide-contrast", skin: "grok", width: 1440, height: 1000, touch: false, contrast: true },
  { name: "phone-light", skin: "grok", width: 390, height: 1000, touch: true, contrast: false },
  { name: "phone-dark", skin: "grok-dark", width: 390, height: 1000, touch: true, contrast: false },
  { name: "phone-sideways", skin: "grok", width: 844, height: 390, touch: true, contrast: false },
  { name: "tablet", skin: "grok", width: 1024, height: 1000, touch: true, contrast: false },
  { name: "narrow-window", skin: "grok", width: 390, height: 1000, touch: false, contrast: false },
];

const PLACES = `[...document.querySelectorAll("[data-sheet] :is(button, input:not([aria-hidden]), textarea, h2, [data-line])")].map((el) => {
  const at = [0, 0]; for (let node = el; node; node = node.offsetParent) { at[0] += node.offsetLeft; at[1] += node.offsetTop; }
  return [el.getAttribute("aria-label") ?? el.dataset.line ?? el.dataset.buttonLook ?? el.tagName, ...at, el.offsetWidth, el.offsetHeight].join(" ");
})`;
const OFF_LINE = `[...document.querySelectorAll("[data-line]")].flatMap((line) => {
  const middle = (box) => (box.top + box.bottom) / 2;
  const boxes = [...line.querySelectorAll("button, [role=status], [data-line] > span")].map((el) => {
    const words = document.createRange(); words.selectNodeContents(el);
    return { name: line.dataset.line + ": " + (el.getAttribute("aria-label") ?? el.textContent), box: el.getBoundingClientRect(), words: el.textContent.trim() && el.matches("button") ? words.getBoundingClientRect() : null };
  });
  const crooked = boxes.filter(({ box, words }) => words && Math.abs(middle(box) - middle(words)) > 0.75).map(({ name }) => name + " is off its own middle");
  const sameHeight = line.dataset.line === "Fills" || line.dataset.line === "Corners" || line.dataset.line === "Text" ? [] : boxes;
  return [...crooked, ...sameHeight.flatMap((one, at) => sameHeight.slice(at + 1).filter((other) => {
    const shared = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
    return shared > Math.min(one.box.height, other.box.height) / 2 && Math.abs(middle(one.box) - middle(other.box)) > 0.75;
  }).map((other) => one.name + " and " + other.name))];
})`;
const CUT_OFF = `[...document.querySelectorAll("[data-sheet], [data-sheet] *")].filter((el) => {
  const style = getComputedStyle(el);
  return !el.closest("[aria-hidden], [data-photo-stage]") && el.clientWidth > 1 && (el.matches("[data-sheet]") || /hidden|clip/.test(style.overflowX)) && el.scrollWidth > el.clientWidth + 1;
}).map((el) => el.getAttribute("aria-label") || el.textContent || el.tagName)`;
const HARD_TO_TOUCH = `[...document.querySelectorAll("[data-sheet] :is(button, [data-stop-slider])")].filter((el) => {
  const reach = (side) => Math.max((el.closest("label") ?? el).getBoundingClientRect()[side], ...["::before", "::after"].map((reaching) => parseFloat(getComputedStyle(el, reaching)[side]) || 0));
  return el.checkVisibility() && reach("height") < 43.5;
}).map((el) => el.getAttribute("aria-label") ?? el.textContent ?? el.dataset.stopSlider)`;
const UNMARKED_FOCUS = `[...document.querySelectorAll("[data-forced=focus] button")].filter((el) => getComputedStyle(el).outlineStyle === "none").map((el) => el.getAttribute("aria-label") ?? el.textContent)`;
const FAINTER_THAN_HOVER = `[...document.querySelectorAll("[data-line]")].filter((line) => {
  const [hovered, focused] = ["hover", "focus"].map((state) => line.querySelector("[data-forced=" + state + "] button"));
  return hovered && focused && getComputedStyle(hovered).color !== getComputedStyle(focused).color;
}).map((line) => line.dataset.line)`;
const SMALL_FIELDS = `[...document.querySelectorAll("[data-sheet] :is(input:not([aria-hidden], [type=range]), textarea)")].filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length`;
const HOLD_SPINNERS = `document.getAnimations().filter((one) => one.effect.getTiming().iterations === Infinity).forEach((one) => { one.pause(); one.currentTime = 0; })`;
const PHONE_WIDTH = 640;
const WORD_SIZES = `["In a row", "Show all", "Auto"].map((words) => words + " " + getComputedStyle([...document.querySelectorAll("[data-sheet] button")].find((el) => el.textContent === words)).fontSize)`;
const OPENED = [
  { name: "menu", press: "Bot menu", shows: "[role=menu]" },
  { name: "dense-menu", press: "Sorting, dense", shows: "[role=menu]" },
  { name: "card", press: "Card", shows: "[role=dialog]" },
  { name: "dropdown", press: "Day", shows: "[data-dropdown-list]:not([hidden])" },
  { name: "dropdown-groups", press: "Thinking", shows: "[data-dropdown-list]:not([hidden])" },
  { name: "dropdown-search", press: "Voice", shows: "[data-dropdown-list]:not([hidden])" },
  { name: "time", press: "Time in a card", shows: "[data-dropdown-list]:not([hidden])" },
  { name: "picker", press: "Which seat", shows: "[role=dialog]" },
  { name: "window-form", press: "A form", shows: "[role=dialog]" },
  { name: "window-list", press: "A list", shows: "[role=dialog]" },
  { name: "window-page", press: "A page", shows: "[role=dialog]" },
  { name: "window-question", press: "A question", shows: "[role=alertdialog]" },
  { name: "message", press: "With Undo", shows: "[data-toast]" },
] as const;
const buttonNamed = (name: string) => `[...document.querySelectorAll("[data-sheet] button")].find((el) => (el.getAttribute("aria-label") ?? el.textContent) === ${JSON.stringify(name)})`;
const popupFaults = (shows: string) => `(() => {
  const popup = [...document.querySelectorAll(${JSON.stringify(shows)})].at(-1);
  const box = popup.getBoundingClientRect();
  const isDrawer = innerWidth < 640 && popup.matches("[aria-modal=true]");
  const outside = box.top < 7.5 || (isDrawer ? box.left !== 0 || box.right !== innerWidth || Math.abs(box.bottom - innerHeight) > 1 : box.left < 7.5 || box.right > innerWidth - 7.5 || box.bottom > innerHeight - 7.5);
  const rows = [...popup.querySelectorAll("[role^=menuitem], [role=option]")].filter((row) => row.checkVisibility());
  const edges = new Set(rows.map((row) => Math.round(row.getBoundingClientRect().left)));
  const cut = rows.filter((row) => row.scrollWidth > row.clientWidth + 1).map((row) => row.textContent);
  const offCentre = popup.matches("[data-toast]") && Math.abs(box.left + box.right - innerWidth) > 2;
  return [...(offCentre ? ["it is off the middle"] : []), ...(outside ? ["it stands in the wrong place: " + [box.left, box.top, box.right, box.bottom, innerWidth, innerHeight].map(Math.round).join(" ")] : []), ...(edges.size > 1 ? ["its rows start at different edges"] : []), ...cut.map((words) => "cut off: " + words)];
})()`;
const PILL_MISSES = `(() => { const pill = document.querySelector("[aria-label=Appearance] [data-segmented-pill]").getBoundingClientRect(); const chosen = document.querySelector("[aria-label=Appearance] [aria-checked=true]").getBoundingClientRect(); return Math.max(Math.abs(pill.left - chosen.left), Math.abs(pill.right - chosen.right)); })()`;

async function forceStates(tab: GalleryTab) {
  await tab.request("DOM.enable");
  await tab.request("CSS.enable");
  const { root } = await tab.request("DOM.getDocument");
  await tab.evaluate(`document.documentElement.dataset.focusNav = ""`);
  for (const [state, forcedPseudoClasses] of Object.entries(FORCED)) {
    const { nodeIds } = await tab.request("DOM.querySelectorAll", { nodeId: root.nodeId, selector: `[data-forced="${state}"] button` });
    for (const nodeId of nodeIds) await tab.request("CSS.forcePseudoState", { nodeId, forcedPseudoClasses });
  }
}

const TAPPED = [...["A list of boxes", "Above each other"].map((line) => `[data-line="${line}"] :is(label, [data-table-card] ~ div button)`), "table[aria-label=Files] button"].join();
const SAY_WHAT_IS_PRESSED = `document.addEventListener("click", (event) => {
  const control = event.target.closest("button");
  if (!control || !window.__pressed) return;
  event.preventDefault();
  event.stopPropagation();
  window.__pressed(control);
}, true)`;
const edgesOf = (at: number) => `(() => {
  const place = document.querySelectorAll(${JSON.stringify(TAPPED)})[${at}];
  place.scrollIntoView({ block: "center", behavior: "instant" });
  const { left, right, top, bottom } = place.getBoundingClientRect(), x = (left + right) / 2, y = (top + bottom) / 2;
  return [["left", left + 2, y], ["right", right - 2, y], ["top", x, top + 2], ["bottom", x, bottom - 2]];
})()`;
const pressedInstead = (at: number) => `(() => {
  const place = document.querySelectorAll(${JSON.stringify(TAPPED)})[${at}], wanted = place.control ?? place;
  const nameOf = (control) => control.getAttribute("aria-label") ?? control.closest("label")?.textContent ?? control.textContent;
  window.__answer = Promise.race([new Promise((done) => { window.__pressed = done; }), new Promise((done) => setTimeout(done, 1000))])
    .then((pressed) => { window.__pressed = null; return pressed === wanted ? null : nameOf(wanted) + ": " + (pressed ? nameOf(pressed) : "nothing"); });
})()`;

async function wrongTaps(tab: GalleryTab): Promise<string[]> {
  await tab.request("Emulation.setTouchEmulationEnabled", { enabled: true });
  await tab.evaluate(`document.body.classList.add("tako-mobile")`);
  await tab.evaluate(SAY_WHAT_IS_PRESSED);
  const wrong: string[] = [];
  const places = await tab.evaluate(`document.querySelectorAll(${JSON.stringify(TAPPED)}).length`);
  expect(places, "places to tap").toBe(10);
  for (let at = 0; at < places; at++) {
    for (const [side, x, y] of await tab.evaluate(edgesOf(at)) as [string, number, number][]) {
      await tab.evaluate(pressedInstead(at));
      await tab.request("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await tab.request("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const instead = await tab.evaluate("window.__answer");
      if (instead) wrong.push(`${side} of ${instead}`);
    }
  }
  await tab.evaluate(`document.activeElement?.blur(); document.body.classList.remove("tako-mobile")`);
  await tab.request("Emulation.setTouchEmulationEnabled", { enabled: false });
  return wrong;
}

async function nameless(tab: GalleryTab): Promise<string[]> {
  const { nodes } = await tab.request("Accessibility.getFullAXTree");
  return nodes.filter((node: { ignored: boolean; role?: { value: string }; name?: { value: string } }) => !node.ignored && NAMED_ROLES.has(node.role?.value ?? "") && !node.name?.value)
    .map((node: { role: { value: string } }) => node.role.value);
}

(UI_E2E_ENABLED ? describe : describe.skip)("the page that shows every control", () => {
  let preview: MountedPreview;
  let folder: string;
  let mouse: GalleryTab;
  let finger: GalleryTab;

  beforeAll(async () => {
    const { chrome } = await ensureUiBrowser();
    if (!chrome) throw new Error("needs the pinned Chrome for Testing");
    folder = mkdtempSync(join(tmpdir(), "tako-design-system-"));
    [preview, mouse, finger] = await Promise.all([
      mountPreview(NO_SERVER, { entry: "/scripts/testing/design-system-preview.tsx", route: "/__design-system.html", title: "Tako's controls", logLevel: "warn", hmr: false }),
      openChromeTab(chrome, join(folder, "mouse"), folder, [NO_SCROLLBARS, MOUSE_POINTER]),
      openChromeTab(chrome, join(folder, "finger"), folder, [NO_SCROLLBARS]),
    ]);
  }, 120_000);

  afterAll(async () => {
    await Promise.all([mouse?.close(), finger?.close(), preview?.close()]);
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it.each(VIEWS)("holds together at $name", async ({ name, skin, width, height: windowHeight, touch, contrast }) => {
    const tab = touch ? finger : mouse;
    await tab.request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "forced-colors", value: contrast ? "active" : "none" }] });
    await tab.request("Emulation.setDeviceMetricsOverride", { width, height: windowHeight, deviceScaleFactor: 1, mobile: false });
    await tab.request("Page.navigate", { url: `${preview.previewUrl}?skin=${skin}` });
    await expect.poll(() => tab.evaluate(`Boolean(window.__showAllBusy) && document.querySelectorAll("[data-segmented-pill][data-visible]").length > 2`), { timeout: 60_000 }).toBe(true);
    await tab.evaluate("document.fonts.ready.then(() => true)");
    expect(await tab.evaluate(`document.fonts.check("13px 'Geist Variable'")`), "the app's own font").toBe(true);

    expect(await tab.evaluate(CUT_OFF), "text that is cut off").toEqual([]);
    expect(await tab.evaluate(OFF_LINE), "controls that miss their line").toEqual([]);
    expect(await nameless(tab), "controls without a name").toEqual([]);
    const wordSize = width < PHONE_WIDTH ? "15px" : "13px";
    expect(await tab.evaluate(WORD_SIZES), "words as large as those of the rows beside them").toEqual([`In a row ${wordSize}`, `Show all ${wordSize}`, `Auto ${wordSize}`]);
    if (touch) {
      expect(await tab.evaluate(HARD_TO_TOUCH), "controls under 44 px for a finger").toEqual([]);
      expect(await tab.evaluate(WRONG_TOUCHES("[data-sheet]")), "a tap inside one control that lands on its neighbour").toEqual([]);
      expect(await wrongTaps(tab), "a tap 2 px inside the edge of one control that presses its neighbour").toEqual([]);
      expect(await tab.evaluate(SMALL_FIELDS), "fields a phone would zoom into").toBe(0);
    }

    const atRest = await tab.evaluate(PLACES);
    await forceStates(tab);
    expect(await tab.evaluate(PLACES), "a hover, a press or the keyboard moved something").toEqual(atRest);
    if (!contrast) expect(await tab.evaluate(FAINTER_THAN_HOVER), "words the keyboard leaves fainter than the mouse").toEqual([]);
    if (contrast) expect(await tab.evaluate(UNMARKED_FOCUS), "controls that hide the system's focus mark in high contrast").toEqual([]);
    if (PICTURES) {
      const height = await tab.evaluate(`document.querySelector("[data-sheet]").offsetHeight`);
      await tab.request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
      mkdirSync(PICTURES, { recursive: true });
      await tab.evaluate(HOLD_SPINNERS);
      for (let y = 0; y < height; y += LONGEST_PICTURE) {
        const { data } = await tab.request("Page.captureScreenshot", { format: "png", clip: { x: 0, y, width, height: Math.min(LONGEST_PICTURE, height - y), scale: 1 } });
        writeFileSync(join(PICTURES, `${name}-${y / LONGEST_PICTURE + 1}.png`), Buffer.from(data, "base64"));
      }
      await tab.request("Emulation.setDeviceMetricsOverride", { width, height: windowHeight, deviceScaleFactor: 1, mobile: false });
    }
    await tab.evaluate("window.__showAllBusy(true)");
    expect(await tab.evaluate(PLACES), "a busy button moved something").toEqual(atRest);
    await tab.evaluate("window.__showAllBusy(false)");

    if (contrast) return;
    await tab.request("Emulation.setDeviceMetricsOverride", { width, height: Math.min(800, windowHeight), deviceScaleFactor: 2, mobile: false });
    for (const { name: opened, press, shows } of OPENED) {
      const places = await tab.evaluate(PLACES);
      await tab.evaluate(`${buttonNamed(press)}.scrollIntoView({ block: "center" })`);
      await tab.evaluate(`${buttonNamed(press)}.focus()`);
      await tab.evaluate(`${buttonNamed(press)}.click()`);
      await expect.poll(() => tab.evaluate(`Boolean(document.querySelector(${JSON.stringify(shows)}))`), { message: opened }).toBe(true);
      await tab.evaluate("new Promise((done) => setTimeout(done, 250))");
      expect(await tab.evaluate(popupFaults(shows)), opened).toEqual([]);
      expect(await tab.evaluate(PLACES), `${opened} moved the page`).toEqual(places);
      if (PICTURES) {
        await tab.evaluate(HOLD_SPINNERS);
        const { data } = await tab.request("Page.captureScreenshot", { format: "png" });
        writeFileSync(join(PICTURES, `${name}-open-${opened}.png`), Buffer.from(data, "base64"));
      }
      if (opened === "message") continue;
      await tab.request("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await expect.poll(() => tab.evaluate(`Boolean(document.querySelector(${JSON.stringify(shows)}))`), { message: `${opened} closes on Escape` }).toBe(false);
      expect(await tab.evaluate(`document.activeElement === ${buttonNamed(press)}`), `${opened} gives focus back`).toBe(true);
    }

    await tab.evaluate(`document.querySelector("[aria-label=Appearance] [data-value=dark]").click()`);
    await expect.poll(() => tab.evaluate(PILL_MISSES)).toBeLessThan(1);
  }, 90_000);
});
