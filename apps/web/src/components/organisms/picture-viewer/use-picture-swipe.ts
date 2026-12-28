import { useRef, type PointerEvent as ReactPointerEvent } from "react";

const SWIPE_SLOP = 8;
const SWIPE_COMMIT = 0.2;
const SWIPE_FLICK = 0.5;
const SWIPE_EDGE = 0.2;

export function usePictureSwipe({ index, count, stageWidth, reduced, go }: {
  index: number;
  count: number;
  stageWidth: number;
  reduced: boolean;
  go: (next: number) => void;
}) {
  const swipe = useRef<{ id: number; x: number; y: number; from: number; horizontal: boolean | null; samples: { at: number; x: number }[] } | null>(null);
  const snapBack = useRef<Animation | null>(null);

  const offsetAt = (event: ReactPointerEvent<HTMLImageElement>) => {
    const start = swipe.current!;
    const offset = start.from + event.clientX - start.x;
    const blocked = offset > 0 ? index === 0 : index === count - 1;
    return { offset: blocked ? offset * SWIPE_EDGE : offset, blocked };
  };

  const settle = (picture: HTMLImageElement, from: number) => {
    picture.style.translate = "";
    if (reduced || from === 0) return;
    snapBack.current = picture.animate([{ translate: `${from}px` }, { translate: "0px" }], { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  };

  const start = (event: ReactPointerEvent<HTMLImageElement>) => {
    const picture = event.currentTarget;
    const from = Number.parseFloat(getComputedStyle(picture).translate) || 0;
    snapBack.current?.cancel();
    picture.style.translate = `${from}px`;
    picture.setPointerCapture(event.pointerId);
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from, horizontal: null, samples: [{ at: event.timeStamp, x: event.clientX }] };
  };

  const move = (event: ReactPointerEvent<HTMLImageElement>) => {
    const begun = swipe.current!;
    if (begun.id !== event.pointerId) return;
    const dx = event.clientX - begun.x;
    const dy = event.clientY - begun.y;
    if (begun.horizontal === null) {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      begun.horizontal = Math.abs(dx) > Math.abs(dy);
    }
    if (!begun.horizontal) return;
    begun.samples = [...begun.samples.filter((sample) => event.timeStamp - sample.at < 100), { at: event.timeStamp, x: event.clientX }];
    event.currentTarget.style.translate = `${offsetAt(event).offset}px`;
  };

  const end = (event: ReactPointerEvent<HTMLImageElement>) => {
    const begun = swipe.current!;
    if (begun.id !== event.pointerId) return;
    const { offset, blocked } = begun.horizontal ? offsetAt(event) : { offset: begun.from, blocked: true };
    swipe.current = null;
    const first = begun.samples[0]!;
    const elapsed = event.timeStamp - first.at;
    const velocity = elapsed > 0 ? (event.clientX - first.x) / elapsed : 0;
    const flung = Math.abs(velocity) >= SWIPE_FLICK && Math.sign(velocity) === Math.sign(offset);
    if (!blocked && (Math.abs(offset) >= stageWidth * SWIPE_COMMIT || flung)) {
      event.currentTarget.style.translate = "";
      go(offset < 0 ? index + 1 : index - 1);
      return;
    }
    settle(event.currentTarget, offset);
  };

  const cancel = (picture: HTMLImageElement) => {
    if (!swipe.current) return;
    swipe.current = null;
    settle(picture, Number.parseFloat(picture.style.translate) || 0);
  };

  return { isSwiping: () => swipe.current !== null, start, move, end, cancel };
}
