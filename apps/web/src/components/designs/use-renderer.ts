import { useEffect, useReducer, useState, type RefObject } from "react";
import { openRenderer, type DesignRenderer } from "./renderer";

export function useRenderer(drawing: RefObject<HTMLCanvasElement | null>): { renderer: DesignRenderer | null; boxesRead: number; failed: boolean; retry: () => void } {
  const [renderer, setRenderer] = useState<DesignRenderer | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [boxesRead, readBoxesAgain] = useReducer((times: number) => times + 1, 0);
  useEffect(() => {
    let wanted = true;
    let opened: DesignRenderer | null = null;
    openRenderer(drawing.current!, { onScreenBoxesChanged: readBoxesAgain }).then((next) => {
      if (!wanted) { next.close(); return; }
      opened = next;
      setRenderer(next);
    }, () => { if (wanted) setFailed(true); });
    return () => {
      wanted = false;
      opened?.close();
      setRenderer(null);
    };
  }, [drawing, attempt]);
  return { renderer, boxesRead, failed, retry: () => { setFailed(false); setAttempt((count) => count + 1); } };
}
