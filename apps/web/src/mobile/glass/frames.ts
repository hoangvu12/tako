import type { GlassFrame } from "./bridge";

export const round = (n: number) => Math.round(n * 2) / 2;

export function frameOf(el: Element): GlassFrame {
  const box = el.getBoundingClientRect();
  return { x: round(box.left), y: round(box.top), w: round(box.width), h: round(box.height) };
}

export function restingFrame(el: Element, dx: number): GlassFrame {
  const box = el.getBoundingClientRect();
  const w = (el as HTMLElement).offsetWidth || box.width;
  const h = (el as HTMLElement).offsetHeight || box.height;
  const cx = box.left + box.width / 2 - dx;
  const cy = box.top + box.height / 2;
  return { x: round(cx - w / 2), y: round(cy - h / 2), w: round(w), h: round(h) };
}

export function covered(el: Element, chat: Element): boolean {
  const doc = el.ownerDocument;
  const box = el.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return true;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  if (x < 0 || y < 0 || x > doc.documentElement.clientWidth || y > doc.documentElement.clientHeight) return false;
  const hit = doc.elementFromPoint(x, y);
  return Boolean(hit) && !chat.contains(hit);
}

const JUMP_COVER = '[role="menu"], [role="listbox"], [data-glass-nav], [data-testid="message-actions"]';

export function jumpCovered(el: Element, chat: Element): boolean {
  const doc = el.ownerDocument;
  const box = el.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return true;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  if (x < 0 || y < 0 || x > doc.documentElement.clientWidth || y > doc.documentElement.clientHeight) return false;
  const hit = doc.elementFromPoint(x, y);
  if (!hit) return false;
  if (!chat.contains(hit)) return true;
  return hit !== el && !el.contains(hit) && Boolean(hit.closest(JUMP_COVER));
}

export function translateY(el: Element): number {
  const matrix = /^matrix(3d)?\((.*)\)$/.exec(getComputedStyle(el).transform);
  if (!matrix) return 0;
  const parts = matrix[2]!.split(",").map(Number);
  return (matrix[1] ? parts[13] : parts[5]) || 0;
}

export function keyboardRide(shell: Element): number {
  const dock = shell.closest("[data-grok-inset]");
  return dock ? translateY(dock) : 0;
}

export function transcriptRoom(chat: Element | null): number {
  const list = chat?.querySelector(".glass-scroller");
  // scrollHeight never drops below clientHeight.
  if (!list || list.scrollHeight > list.clientHeight + 1) return 0;
  const top = list.getBoundingClientRect().top;
  let end = 0;
  for (const child of list.children) {
    const position = getComputedStyle(child).position;
    if (position === "absolute" || position === "fixed") continue;
    end = Math.max(end, child.getBoundingClientRect().bottom - top);
  }
  return Math.max(0, Math.round(list.clientHeight - end));
}
