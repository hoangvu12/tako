import { useEffect, useRef, useState, type RefObject } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

const STEP = 16;

function holdPageCursor(held: boolean) {
  document.body.style.cursor = held ? "col-resize" : "";
  document.body.style.userSelect = held ? "none" : "";
}

/** The right side's left edge: its hairline, and a strip over it that a drag or the arrow keys resize the side by. A
 * double-click takes it back to the width it has until it's dragged. */
export function PanelResizeEdge({ column, onResize, onResized }: {
  column: RefObject<HTMLElement | null>;
  onResize: (width: number) => void;
  onResized: (width: number | null) => void;
}) {
  const drag = useRef<{ x: number; from: number; to: number | null; frame: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [spoken, setSpoken] = useState<number>();
  const widthNow = () => Math.round(column.current?.getBoundingClientRect().width ?? 0);
  useEffect(() => () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
    holdPageCursor(false);
  }, []);
  const end = () => {
    const ended = drag.current;
    if (!ended) return;
    drag.current = null;
    cancelAnimationFrame(ended.frame);
    setDragging(false);
    holdPageCursor(false);
    if (ended.to === null) return;
    onResize(ended.to);
    onResized(widthNow());
  };
  return (
    <>
      <span aria-hidden="true" data-panel-edge className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[0.5px] bg-edge max-md:hidden" />
      <div
        role="separator"
        aria-label={t("side.resize")}
        aria-orientation="vertical"
        aria-valuemax={window.innerWidth}
        aria-valuenow={spoken}
        tabIndex={0}
        data-panel-resize={dragging ? "dragging" : ""}
        className={cn("absolute inset-y-0 left-0 z-20 hidden w-2 cursor-col-resize touch-none outline-none md:block",
          "after:absolute after:inset-y-0 after:left-0 after:w-0.5 after:transition-[background-color] after:duration-150 after:ease-[ease]",
          "hover:after:bg-ink/15 data-[panel-resize=dragging]:after:bg-ink/25 focus-visible:after:bg-focus")}
        onFocus={() => setSpoken(widthNow())}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, from: widthNow(), to: null, frame: 0 };
          setDragging(true);
          holdPageCursor(true);
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          current.to = current.from + current.x - event.clientX;
          if (current.frame) return;
          current.frame = requestAnimationFrame(() => {
            current.frame = 0;
            if (drag.current === current && current.to !== null) onResize(current.to);
          });
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => onResized(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          onResize(widthNow() + (event.key === "ArrowLeft" ? STEP : -STEP));
          const width = widthNow();
          onResized(width);
          setSpoken(width);
        }}
      />
    </>
  );
}
