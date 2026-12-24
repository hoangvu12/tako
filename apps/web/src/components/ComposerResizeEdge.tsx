import { useEffect, useRef, useState, type RefObject } from "react";

import { cn } from "@/lib/cn";
import { FIELD_MIN, fieldHeightForKey, fieldHeightMax, setComposerFieldHeight, useComposerFieldHeight } from "@/lib/composer-dock";
import { t } from "@/lib/i18n";

/** The composer's top edge: a strip a drag or the arrow keys make the message field taller by, up to half the chat. A
 * double-click lets the field size to its text again. The height is kept for the next start. */
export function ComposerResizeEdge({ shellRef, inputRef, onResizing }: {
  shellRef: RefObject<HTMLElement | null>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onResizing: (resizing: boolean) => void;
}) {
  const height = useComposerFieldHeight();
  const drag = useRef<{ y: number; from: number; max: number; to: number | null; frame: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [max, setMax] = useState(FIELD_MIN);
  useEffect(() => () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
  }, []);
  const measure = () => {
    const shell = shellRef.current, input = inputRef.current;
    const chat = shell?.closest("main")?.clientHeight ?? window.innerHeight;
    const fieldNow = input?.offsetHeight ?? FIELD_MIN;
    const next = fieldHeightMax(chat, (shell?.offsetHeight ?? fieldNow) - fieldNow);
    setMax(next);
    return { fieldNow, max: next };
  };
  const end = () => {
    const ended = drag.current;
    if (!ended) return;
    drag.current = null;
    cancelAnimationFrame(ended.frame);
    setDragging(false);
    onResizing(false);
    if (ended.to !== null) setComposerFieldHeight(ended.to, ended.max, true);
  };
  return (
    <div
      role="separator"
      aria-label={t("composer.resizeAria")}
      aria-orientation="horizontal"
      aria-valuemin={FIELD_MIN}
      aria-valuemax={Math.max(FIELD_MIN, max)}
      aria-valuenow={Math.min(Math.max(FIELD_MIN, max), height ?? FIELD_MIN)}
      tabIndex={0}
      data-composer-resize={dragging ? "dragging" : ""}
      onFocus={measure}
      onPointerEnter={measure}
      className="group/edge absolute inset-x-6 -top-1.5 z-10 flex h-3 cursor-ns-resize touch-none justify-center outline-none"
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const { fieldNow, max: limit } = measure();
        drag.current = { y: event.clientY, from: fieldNow, max: limit, to: null, frame: 0 };
        setDragging(true);
        onResizing(true);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        current.to = current.from + current.y - event.clientY;
        if (current.frame) return;
        current.frame = requestAnimationFrame(() => {
          current.frame = 0;
          if (drag.current === current && current.to !== null) setComposerFieldHeight(current.to, current.max);
        });
      }}
      onLostPointerCapture={end}
      onDoubleClick={() => setComposerFieldHeight(null, max, true)}
      onKeyDown={(event) => {
        const { fieldNow, max: limit } = measure();
        const next = fieldHeightForKey(event.key, height ?? fieldNow, limit);
        if (next === undefined) return;
        event.preventDefault();
        setComposerFieldHeight(next, limit, true);
      }}
    >
      <span
        aria-hidden="true"
        className={cn("mt-[5px] h-[3px] w-8 rounded-full bg-ink/20 opacity-0 transition-opacity duration-150 ease-[ease]",
          "group-hover/edge:opacity-100 group-focus-visible/edge:bg-focus group-focus-visible/edge:opacity-100 group-data-[composer-resize=dragging]/edge:bg-ink/30 group-data-[composer-resize=dragging]/edge:opacity-100")}
      />
    </div>
  );
}
