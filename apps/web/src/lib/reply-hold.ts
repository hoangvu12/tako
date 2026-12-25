import { phoneApp } from "@/lib/store-app";

export const READING_PEEK_PX = 40;

export const holdsLongReplies = (): boolean => !phoneApp();

export function replyHoldTop({ replyTop, inset, end, current }: { replyTop: number; inset: number; end: number; current: number }): number | null {
  const hold = Math.max(0, replyTop - inset - READING_PEEK_PX);
  if (end <= hold || current > hold + 2) return null;
  return hold;
}

const px = (style: CSSStyleDeclaration, name: string) => {
  const value = parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
};

/** How much of the transcript's top the person does not see: the header the glass skins draw over it, and on the
 * iPhone with the keyboard up, the part of the page the native side lifts above the screen (`--m-lift`). */
export function readingInset(scroller: HTMLElement): number {
  const style = getComputedStyle(scroller);
  return px(style, "--glass-top") + px(style, "--m-lift");
}

export function contentTop(scroller: HTMLElement, row: Element, drawnAt = 0): number {
  return row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - drawnAt;
}

export function growingReply(column: HTMLElement): HTMLElement | null {
  const last = [...column.querySelectorAll<HTMLElement>("[data-arrival]")].at(-1);
  return last?.getAttribute("data-arrival") === "start" ? last : null;
}

export function landingReply(arrivals: readonly HTMLElement[]): HTMLElement | null {
  let first: HTMLElement | null = null;
  for (const row of arrivals) {
    if (row.getAttribute("data-arrival") === "start") first ??= row;
    else first = null;
  }
  return first;
}
