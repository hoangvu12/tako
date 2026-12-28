import { useEffect, useRef, useState } from "react";
import { dockOrder } from "../mood";
import type { AmbientBot } from "../types";

const NO_ORDER: readonly string[] = [];

export function useDockOrder(bots: readonly AmbientBot[], save: (ids: string[]) => void, saved: readonly string[] = NO_ORDER) {
  const [ids, setIds] = useState<string[]>([]);
  const idsNow = useRef(ids);
  idsNow.current = ids;
  const isDragging = useRef(false), wasDragged = useRef(false);
  useEffect(() => {
    if (isDragging.current) return;
    const next = dockOrder(bots, saved).map(({ id }) => id);
    setIds((was) => (was.length === next.length && was.every((id, index) => id === next[index]) ? was : next));
  }, [bots, saved]);
  const nudge = (id: string, step: -1 | 1) => {
    const from = ids.indexOf(id), to = from + step;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = ids.with(from, ids[to]!).with(to, id);
    setIds(next);
    save(next);
  };
  return {
    ids, setIds, nudge, isDragging,
    press: () => { wasDragged.current = false; },
    dragStart: () => { isDragging.current = true; wasDragged.current = true; },
    dragEnd: () => { isDragging.current = false; save(idsNow.current); },
    takeClickAfterDrag: () => {
      const was = wasDragged.current;
      wasDragged.current = false;
      return was;
    },
  };
}
