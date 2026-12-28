import { TOOLTIP } from "@/lib/motion-presets";

const TRIGGERS = "[title], [data-tip-title], [data-tip-clipped]";

export interface TipSheet {
  id: string;
  isOpen: () => boolean;
  open: (words: string, element: HTMLElement, atOnce: boolean) => void;
  close: () => void;
}

const fits = (element: HTMLElement) => element.scrollWidth <= element.clientWidth;

function triggerAt(target: EventTarget | null): HTMLElement | null {
  let element = target instanceof Element ? target.closest<HTMLElement>(TRIGGERS) : null;
  while (element && element.dataset.tipClipped !== undefined && fits(element)) element = element.parentElement?.closest<HTMLElement>(TRIGGERS) ?? null;
  return element;
}

const hasItsOwnName = (element: HTMLElement) => element.hasAttribute("aria-label") || element.hasAttribute("aria-labelledby") || Boolean(element.textContent?.trim());

function holdTitle(element: HTMLElement): string {
  const { tipClipped } = element.dataset;
  const title = element.getAttribute("title");
  if (tipClipped !== undefined) return tipClipped;
  if (title === null || !title.trim()) return element.dataset.tipTitle ?? "";
  element.dataset.tipTitle = title;
  element.removeAttribute("title");
  if (!hasItsOwnName(element)) {
    element.setAttribute("aria-label", title);
    element.dataset.tipLabel = "";
  }
  return title;
}

function giveTitleBack(element: HTMLElement, tipId: string) {
  const { tipTitle } = element.dataset;
  if (tipTitle !== undefined && !element.hasAttribute("title")) element.setAttribute("title", tipTitle);
  if (element.dataset.tipLabel !== undefined) element.removeAttribute("aria-label");
  if (element.getAttribute("aria-describedby") === tipId) element.removeAttribute("aria-describedby");
  delete element.dataset.tipTitle;
  delete element.dataset.tipLabel;
}

export function readTitles(sheet: TipSheet) {
  let held: HTMLElement | null = null;
  let pressed: HTMLElement | null = null;
  let opening = 0;
  let closing = 0;
  let cooled = -Infinity;

  const release = () => {
    window.clearTimeout(opening);
    window.clearTimeout(closing);
    closing = 0;
    if (held) giveTitleBack(held, sheet.id);
    held = null;
  };
  const show = (element: HTMLElement, words: string, atOnce: boolean) => {
    if (!element.isConnected) return release();
    if (!element.hasAttribute("aria-describedby")) element.setAttribute("aria-describedby", sheet.id);
    sheet.open(words, element, atOnce);
  };
  const hide = () => {
    if (sheet.isOpen()) sheet.close();
    release();
  };
  const reach = (element: HTMLElement, byKeyboard: boolean) => {
    if (element === pressed && !byKeyboard) return;
    if (element === held) {
      window.clearTimeout(closing);
      closing = 0;
      return;
    }
    const atOnce = byKeyboard || sheet.isOpen() || performance.now() - cooled < TOOLTIP.warm;
    release();
    const words = holdTitle(element).trim();
    if (!words) return hide();
    held = element;
    if (atOnce) return show(element, words, true);
    opening = window.setTimeout(() => show(element, words, false), TOOLTIP.openDelay);
  };

  const listeners = {
    pointerover: (event: PointerEvent) => {
      const element = event.pointerType === "mouse" ? triggerAt(event.target) : null;
      if (element) reach(element, false);
    },
    pointerout: ({ relatedTarget: next }: PointerEvent) => {
      const inside = (element: HTMLElement | null) => next instanceof Node && Boolean(element?.contains(next));
      if (!inside(pressed)) pressed = null;
      if (!held || inside(held)) return;
      if (!sheet.isOpen()) release();
      else if (!closing) closing = window.setTimeout(hide, TOOLTIP.closeDelay);
    },
    pointerdown: (event: PointerEvent) => { hide(); pressed = triggerAt(event.target); },
    focusin: (event: FocusEvent) => {
      const element = triggerAt(event.target);
      if (element && element === event.target && element.matches(":focus-visible")) reach(element, true);
    },
    focusout: hide,
    keydown: (event: KeyboardEvent) => { if (event.key === "Escape") hide(); },
    scroll: hide,
    blur: (event: FocusEvent) => { if (event.target === window) hide(); },
  };
  const wire = (how: "addEventListener" | "removeEventListener") => {
    for (const [name, listener] of Object.entries(listeners)) window[how](name, listener as EventListener, true);
  };
  return {
    start: () => wire("addEventListener"),
    stop: () => { wire("removeEventListener"); hide(); },
    closed: () => { cooled = performance.now(); release(); },
  };
}
