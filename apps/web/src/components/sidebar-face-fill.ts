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
  const asked = new Set<Draw>();
  let drawnAtOnce = 0;
  let started = false;
  let finished = false;

  const drawScrolledTo = ({ target }: Event) => {
    const list = target as Node;
    const near = [...waiting].filter(([slot]) => list.contains(slot) && nearWindow(slot));
    if (near.length > 0) flushSync(() => near.forEach(([, draw]) => draw()));
  };
  const afterPaint = (work: () => void) => requestAnimationFrame(() => setTimeout(work));
  const step = () => {
    if (waiting.size === 0) {
      finished = true;
      document.removeEventListener("scroll", drawScrolledTo, true);
      return;
    }
    const next = [...waiting.values()].filter((draw) => !asked.has(draw)).slice(0, FACES_PER_STEP);
    startTransition(() => next.forEach((draw) => { asked.add(draw); draw(); }));
    afterPaint(step);
  };

  return {
    get finished() { return finished; },
    add(slot, draw) {
      if (!started) {
        started = true;
        document.addEventListener("scroll", drawScrolledTo, { capture: true, passive: true });
        afterPaint(step);
      }
      if (finished || drawnAtOnce < rowsPerWindow()) {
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
