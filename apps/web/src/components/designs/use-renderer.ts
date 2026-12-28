import { useLayoutEffect, useReducer, useState, type RefObject } from "react";
import { keepDrawing, keptDrawing, openDrawing, takeKeptDrawing, type Drawing } from "./drawings";
import type { DesignRenderer } from "./renderer";

function addCanvas(place: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.className = "block size-full";
  canvas.ariaHidden = "true";
  place.replaceChildren(canvas);
  return canvas;
}

export function useRenderer(place: RefObject<HTMLElement | null>, keptAs?: string): { renderer: DesignRenderer | null; boxesRead: number; failed: boolean; retry: () => void } {
  const [drawing, setDrawing] = useState<Drawing | null>(() => (keptAs && keptDrawing(keptAs)) || null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [boxesRead, readBoxesAgain] = useReducer((times: number) => times + 1, 0);
  useLayoutEffect(() => {
    let wanted = true;
    let opened = keptAs ? takeKeptDrawing(keptAs) : undefined;
    if (opened) {
      opened.onScreenBoxesChanged = readBoxesAgain;
      place.current!.replaceChildren(opened.canvas);
    } else openDrawing(addCanvas(place.current!), readBoxesAgain).then((next) => {
      if (!wanted) { next.renderer.close(); return; }
      opened = next;
      setDrawing(next);
    }, () => { if (wanted) setFailed(true); });
    setDrawing(opened ?? null);
    return () => {
      wanted = false;
      if (opened && keptAs) keepDrawing(keptAs, opened);
      else opened?.renderer.close();
    };
  }, [place, keptAs, attempt]);
  return { renderer: drawing && drawing.renderer, boxesRead, failed, retry: () => { setFailed(false); setAttempt((count) => count + 1); } };
}
