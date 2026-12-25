import { createContext, startTransition, useContext, useLayoutEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

const SHORTEST_ROW_PX = 52;
/** React 19 warns in development about more than 10 updates in one transition. */
const FACES_PER_STEP = 10;

type Draw = () => void;

export interface FaceFill {
  readonly finished: boolean;
  add(slot: Element, draw: Draw): () => void;
}

const rowsPerWindow = () => Math.ceil(innerHeight / SHORTEST_ROW_PX);
const nearWindow = (slot: Element) => {
  const { top, bottom } = slot.getBoundingClientRect();
  return bottom > -innerHeight && top < 2 * innerHeight;
};

export function createFaceFill(): FaceFill {
  const waiting = new Map<Element, Draw>();
  let drawnAtOnce = 0;
  let started = false;
  let painted = false;
  let finished = false;
  let lastStep: Element[] = [];

  const drawScrolledToThenRest = ({ target }: Event) => {
    const list = target as Node;
    const scrolled = [...waiting].filter(([slot]) => list.contains(slot));
    if (scrolled.length === 0) return;
    const near = scrolled.filter(([slot]) => nearWindow(slot));
    flushSync(() => near.forEach(([, draw]) => draw()));
    setTimeout(() => waiting.forEach((draw) => draw()));
  };
  const afterPaint = (work: () => void) => requestAnimationFrame(() => setTimeout(work));
  const step = () => {
    painted = true;
    if (waiting.size === 0) {
      finished = true;
      document.removeEventListener("scroll", drawScrolledToThenRest, true);
      return;
    }
    const lastStepShown = !lastStep.some((slot) => waiting.has(slot));
    if (lastStepShown) {
      const next = [...waiting].slice(0, FACES_PER_STEP);
      lastStep = next.map(([slot]) => slot);
      startTransition(() => next.forEach(([, draw]) => draw()));
    }
    afterPaint(step);
  };

  return {
    get finished() { return finished; },
    add(slot, draw) {
      if (!started) {
        started = true;
        document.addEventListener("scroll", drawScrolledToThenRest, { capture: true, passive: true });
        afterPaint(step);
      }
      if (finished || drawnAtOnce < rowsPerWindow() || (painted && nearWindow(slot))) {
        drawnAtOnce += 1;
        draw();
        return () => {};
      }
      waiting.set(slot, draw);
      return () => waiting.delete(slot);
    },
  };
}

export const RowFaces = createContext<FaceFill | null>(null);

export function useRowFaceDrawn(slot: RefObject<Element | null>): boolean {
  const fill = useContext(RowFaces);
  const [drawn, setDrawn] = useState(() => fill === null || fill.finished);
  useLayoutEffect(() => {
    if (!drawn) return fill?.add(slot.current!, () => setDrawn(true));
  }, [drawn, fill, slot]);
  return drawn;
}
