import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { rememberRenderedSize, renderedSize } from "@/lib/image-cache";

const SETTLED_MS = 400;

export function useAppHeight(messageId: string, row: RefObject<HTMLElement | null>, start: number): [number, (height: number) => void] {
  const [height, setHeight] = useState(start);
  const unsaved = useRef<{ timer: ReturnType<typeof setTimeout>; save(): void } | null>(null);
  const sizeAt = (width: number) => `page:${messageId}:${width}`;

  useLayoutEffect(() => {
    const known = renderedSize(sizeAt(row.current?.clientWidth ?? 0));
    if (known) setHeight(known.h);
  }, [messageId]);

  useEffect(() => () => {
    if (!unsaved.current) return;
    clearTimeout(unsaved.current.timer);
    unsaved.current.save();
  }, []);

  const onHeight = useCallback((next: number) => {
    setHeight(next);
    const width = row.current?.clientWidth ?? 0;
    if (unsaved.current) clearTimeout(unsaved.current.timer);
    const save = () => { unsaved.current = null; rememberRenderedSize(sizeAt(width), { w: width, h: next }); };
    unsaved.current = { save, timer: setTimeout(save, SETTLED_MS) };
  }, [messageId]);
  return [height, onHeight];
}
