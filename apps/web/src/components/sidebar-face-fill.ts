import { createContext, useContext, useLayoutEffect, useState, type RefObject } from "react";

const SHORTEST_ROW_PX = 52;
const FACES_PER_STEP = 10;

type Draw = () => void;

export interface FaceFill {
  readonly finished: boolean;
  add(slot: Element, draw: Draw): () => void;
}

const pxFromWindow = (slot: Element) => {
  const { top, bottom } = slot.getBoundingClientRect();
  return Math.max(-bottom, top - innerHeight, 0);
};

export function createFaceFill(): FaceFill {
  const waiting = new Map<Element, Draw>();
  let drawnWithPage = 0;
  let finished = false;
  let stepping = false;
  let frame = 0;
  let timer = 0;

  const stepAfterPaint = () => { frame = requestAnimationFrame(() => { timer = window.setTimeout(step); }); };
  const step = () => {
    if (waiting.size === 0) { finished = true; return; }
    const nearest = [...waiting].map(([slot, draw]) => ({ draw, away: pxFromWindow(slot) })).sort((a, b) => a.away - b.away);
    nearest.slice(0, FACES_PER_STEP).forEach(({ draw }) => draw());
    stepAfterPaint();
  };
  const leave = (slot: Element) => {
    waiting.delete(slot);
    if (waiting.size > 0) return;
    finished = true;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };

  return {
    get finished() { return finished; },
    add(slot, draw) {
      if (!finished && !stepping) {
        stepping = true;
        stepAfterPaint();
      }
      if (finished || drawnWithPage * SHORTEST_ROW_PX < innerHeight) {
        drawnWithPage += 1;
        draw();
        return () => {};
      }
      waiting.set(slot, draw);
      return () => leave(slot);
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
