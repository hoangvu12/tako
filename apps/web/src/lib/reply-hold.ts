import { phoneApp } from "@/lib/store-app";
import { missedReply } from "@/state/live-reply";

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

export function readingInset(scroller: HTMLElement): number {
  const style = getComputedStyle(scroller);
  return px(style, "--glass-top");
}

export function contentTop(scroller: HTMLElement, row: Element, drawnAt = 0): number {
  return row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - drawnAt;
}

export function growingReply(column: HTMLElement): HTMLElement | null {
  const last = [...column.querySelectorAll<HTMLElement>("[data-arrival]")].at(-1);
  return last?.getAttribute("data-arrival") === "start" ? last : null;
}

export function roomForReply(scroller: HTMLElement, drawnAt: number): number {
  const workingLine = scroller.querySelector(".turn-status-slot");
  const underReplies = workingLine ? scroller.scrollHeight - contentTop(scroller, workingLine, drawnAt) : 0;
  return scroller.clientHeight - underReplies - readingInset(scroller) - READING_PEEK_PX;
}

const wasMissed = (row: HTMLElement): boolean => missedReply(row.closest<HTMLElement>("[data-mid]")?.dataset.mid ?? "");

export function landingReply(arrivals: readonly HTMLElement[], room: number): HTMLElement | null {
  let first: HTMLElement | null = null;
  for (const row of arrivals) {
    if (row.getAttribute("data-arrival") !== "start") first = null;
    else if (!first || (wasMissed(row) && row.getBoundingClientRect().top - first.getBoundingClientRect().top <= room)) first = row;
  }
  return first;
}
