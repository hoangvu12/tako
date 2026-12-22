const settlers = new WeakMap<HTMLElement, () => void>();

export function onTranscriptSettle(scroller: HTMLElement, settle: () => void): void {
  settlers.set(scroller, settle);
}

export function settleTranscriptBeforeMeasuring(scroller: HTMLElement): void {
  settlers.get(scroller)?.();
}

export const glidingElements = new WeakSet<Element>();

export function layoutBoxOf(el: Element): DOMRect {
  const box = el.getBoundingClientRect();
  if (!glidingElements.has(el)) return box;
  const { e, f } = new DOMMatrix(getComputedStyle(el).transform);
  return new DOMRect(box.x - e, box.y - f, box.width, box.height);
}
