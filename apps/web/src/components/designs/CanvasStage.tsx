import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { COMPOSER_FIELD, escapeIsUnclaimed } from "@/lib/composer-focus";
import { useMediaQuery } from "@/lib/use-media-query";
import { SIDE_COLUMN } from "../column-glide";
import { lazyScreen } from "../lazy-screen";
import { PAST_THE_EDGE } from "../SideColumn";
import { closeCanvas, useOpenCanvas, type CanvasTarget } from "./open-canvas";
import { stepBack } from "./picks";

export const DesignCanvas = lazyScreen("DesignCanvas", async () => (await import("./DesignCanvas")).DesignCanvas);

const SIDEBAR_ICONS_WIDTH = 80;
const CHAT_WIDTH = 372;
const CANVAS_MIN_WIDTH = 548;
const FITS_BESIDE_THE_CHAT = `(min-width: ${SIDEBAR_ICONS_WIDTH + CHAT_WIDTH + CANVAS_MIN_WIDTH}px)`;

export function CanvasStage({ chatId, threadId, children }: { chatId: string | undefined; threadId: string | undefined; children: ReactNode }) {
  const canvas = useOpenCanvas();
  const beside = useMediaQuery(FITS_BESIDE_THE_CHAT, true);
  const open = canvas?.phase === "open";
  const column = useRef<HTMLDivElement>(null);
  useEscape(column, open ? canvas.target : null, threadId);
  const elsewhere = open && canvas.target.openedFromChatId !== chatId;
  useLayoutEffect(() => {
    if (elsewhere) queueMicrotask(closeCanvas);
  }, [elsewhere]);
  return (
    <div data-canvas-stage className="relative flex min-w-0 flex-1">
      <div className={open && beside ? "flex shrink-0" : "contents"} style={{ width: CHAT_WIDTH }} inert={open && !beside}>{children}</div>
      {canvas && (
        <div
          ref={column}
          data-canvas-column={open ? "open" : "closing"}
          {...{ [SIDE_COLUMN]: "" }}
          inert={!open}
          className={cn("z-[35] flex h-full", !open ? PAST_THE_EDGE : beside ? "relative min-w-0 flex-1" : "absolute inset-0")}
        >
          <DesignCanvas key={canvas.target.designId} target={canvas.target} />
        </div>
      )}
    </div>
  );
}

function useEscape(canvas: RefObject<HTMLElement | null>, open: CanvasTarget | null, threadId: string | undefined) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const { target } = event;
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !(target instanceof Element)) return;
      const page = target === document.body || target === document.documentElement;
      if (!canvas.current?.contains(target) && !target.matches(COMPOSER_FIELD) && !escapeIsUnclaimed(target, page)) return;
      event.preventDefault();
      if (!threadId || !stepBack(threadId, open.designId)) closeCanvas();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvas, open, threadId]);
}
