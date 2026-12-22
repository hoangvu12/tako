import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { COMPOSER_FIELD, escapeIsUnclaimed } from "@/lib/composer-focus";
import { useSidebarDensity } from "@/lib/sidebar-preferences";
import { SIDE_COLUMN } from "../column-glide";
import { lazyScreen } from "../lazy-screen";
import { PAST_THE_EDGE } from "../SideColumn";
import { closeCanvas, useOpenCanvas, type CanvasTarget } from "./open-canvas";
import { stepBack } from "./picks";

export const DesignCanvas = lazyScreen("DesignCanvas", async () => (await import("./DesignCanvas")).DesignCanvas);

const CHAT_WIDTH = 372;
const CANVAS_MIN_WIDTH = 548;

export function CanvasStage({ chatId, threadId, children }: { chatId: string | undefined; threadId: string | undefined; children: ReactNode }) {
  const canvas = useOpenCanvas();
  const open = canvas?.phase === "open";
  const stage = useRef<HTMLDivElement>(null);
  const beside = useFitsBesideTheChat(stage, open);
  const column = useRef<HTMLDivElement>(null);
  useEscape(column, open ? canvas.target : null, threadId);
  const elsewhere = open && canvas.target.openedFromChatId !== chatId;
  useLayoutEffect(() => {
    if (elsewhere) queueMicrotask(closeCanvas);
  }, [elsewhere]);
  return (
    <div ref={stage} data-canvas-stage className="relative flex min-w-0 flex-1">
      <div className={open && beside ? "flex shrink-0" : "contents"} style={{ width: CHAT_WIDTH }} inert={open && !beside}>{children}</div>
      {canvas && (
        <div
          ref={column}
          data-canvas-column={open ? "open" : "closing"}
          {...{ [SIDE_COLUMN]: "" }}
          inert={!open}
          className={cn("z-[35] flex h-full", !open ? PAST_THE_EDGE : beside ? "relative min-w-0 flex-1" : "absolute inset-0")}
        >
          <DesignCanvas target={canvas.target} />
        </div>
      )}
    </div>
  );
}

function useFitsBesideTheChat(stage: RefObject<HTMLElement | null>, open: boolean): boolean {
  const [fits, setFits] = useState(true);
  const sidebar = useSidebarDensity();
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => setFits(stage.current!.clientWidth >= CHAT_WIDTH + CANVAS_MIN_WIDTH);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, [stage, open, sidebar]);
  return fits;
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
