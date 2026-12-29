import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { rememberRenderedSize, renderedSize } from "@/lib/image-cache";
import type { AppPayload } from "../../../../../../packages/shared/app";
import { PHONE_PAGE_BELOW } from "../../../../../../packages/shared/app-frame/page-height";

const SETTLED_MS = 400;

export function useAppHeight<Start extends number | undefined>(messageId: string, row: RefObject<HTMLElement | null>, { height: wide, phoneHeight }: AppPayload, start: Start): [number | Start, (height: number) => void] {
  const [height, setHeight] = useState<number | Start>(wide ?? start);
  const unsaved = useRef<{ timer: ReturnType<typeof setTimeout>; save(): void } | null>(null);
  const widthNow = () => row.current?.clientWidth ?? 0;
  const sizeAt = (width: number) => `page:${messageId}:${width}`;

  useLayoutEffect(() => {
    const width = widthNow();
    const known = renderedSize(sizeAt(width))?.h ?? (width < PHONE_PAGE_BELOW ? phoneHeight : undefined);
    if (known) setHeight(known);
  }, [messageId]);

  useEffect(() => () => {
    if (!unsaved.current) return;
    clearTimeout(unsaved.current.timer);
    unsaved.current.save();
  }, []);

  const onHeight = useCallback((next: number) => {
    setHeight(next);
    const width = widthNow();
    if (unsaved.current) clearTimeout(unsaved.current.timer);
    const save = () => { unsaved.current = null; rememberRenderedSize(sizeAt(width), { w: width, h: next }); };
    unsaved.current = { save, timer: setTimeout(save, SETTLED_MS) };
  }, [messageId]);
  return [height, onHeight];
}
