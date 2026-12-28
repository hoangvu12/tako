import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setPinnedCircleOrder, usePinnedCircleOrder } from "@/lib/sidebar-preferences";
import { PINNED_CIRCLE_DRAG_TYPE, pinnedCircleDropPlace, rankPinnedCircles, reorderPinnedCircles, type PinnedCircleDrop, type PinnedCircleDropPlace } from "@/lib/pinned-circle-order";
import { useStoreRef } from "@/state/store-ref";
import { sameContent } from "./same";

type TileDrag = {
  reorder: (movedId: string, targetId: string, place: PinnedCircleDropPlace) => void;
  setDragging: (id: string | null) => void;
  setDrop: (drop: PinnedCircleDrop | null) => void;
};

export type TileDragProps = { drag?: TileDrag; dragging?: boolean; drop?: PinnedCircleDrop | null; prevId?: string; nextId?: string };

const tileDropPlace = (event: DragEvent<HTMLElement>) =>
  pinnedCircleDropPlace(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), document.documentElement.dir === "rtl");

const isTileDrag = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(PINNED_CIRCLE_DRAG_TYPE);

function tileDropClass({ axis, place }: PinnedCircleDrop): string {
  if (axis === "y") return place === "before" ? "shadow-[0_-2px_var(--color-accent)]" : "shadow-[0_2px_var(--color-accent)]";
  return place === "before" ? "shadow-[-2px_0_var(--color-accent)]" : "shadow-[2px_0_var(--color-accent)]";
}

export function tileDragClass({ drag, dragging = false, drop = null }: TileDragProps): string {
  return cn(drag && "cursor-grab select-none active:cursor-grabbing", dragging && "opacity-40", drop && !dragging && tileDropClass(drop));
}

export function tileDragHandlers(botId: string, { drag, dragging = false, prevId, nextId }: TileDragProps) {
  if (!drag) return {};
  return {
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.stopPropagation();
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(PINNED_CIRCLE_DRAG_TYPE, botId);
      drag.setDragging(botId);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!isTileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      drag.setDrop(dragging ? null : { id: botId, ...tileDropPlace(event) });
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!isTileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      drag.reorder(event.dataTransfer.getData(PINNED_CIRCLE_DRAG_TYPE), botId, tileDropPlace(event).place);
      drag.setDragging(null);
      drag.setDrop(null);
    },
    onDragEnd: () => { drag.setDragging(null); drag.setDrop(null); },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.key === "ArrowUp" ? prevId : event.key === "ArrowDown" ? nextId : undefined;
      if (!target) return;
      event.preventDefault();
      drag.reorder(botId, target, event.key === "ArrowUp" ? "before" : "after");
    },
  };
}

export function useTileDrag(shown: readonly string[]) {
  const store = useStoreRef();
  const saved = usePinnedCircleOrder();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<PinnedCircleDrop | null>(null);
  const [moved, setMoved] = useState("");
  const latest = useRef({ store, saved, shown });
  useLayoutEffect(() => { latest.current = { store, saved, shown }; });
  const [drag] = useState<TileDrag>(() => ({
    reorder: (movedId, targetId, place) => {
      const { store, saved, shown } = latest.current;
      const next = reorderPinnedCircles(saved, shown, movedId, targetId, place);
      if (!next) return;
      setPinnedCircleOrder(next);
      const order = rankPinnedCircles(shown.map((id) => ({ id })), next).map(({ id }) => id);
      const name = store.state().bots.find((bot) => bot.id === movedId)?.name ?? "";
      setMoved(t("sidebar.section.moved", { name, position: order.indexOf(movedId) + 1, count: order.length }));
    },
    setDragging: setDraggingId,
    setDrop: (next) => setDrop((current) => (sameContent(current, next) ? current : next)),
  }));
  const dragProps = (botId: string): TileDragProps => {
    if (shown.length < 2) return {};
    const index = shown.indexOf(botId);
    return { drag, dragging: draggingId === botId, drop: drop?.id === botId ? drop : null, prevId: shown[index - 1], nextId: shown[index + 1] };
  };
  const frameProps = {
    onDragOver: (event: DragEvent<HTMLElement>) => { if (isTileDrag(event)) { event.preventDefault(); event.stopPropagation(); } },
    onDrop: (event: DragEvent<HTMLElement>) => { if (isTileDrag(event)) { event.preventDefault(); event.stopPropagation(); setDraggingId(null); setDrop(null); } },
    onDragLeave: (event: DragEvent<HTMLElement>) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrop(null); },
  };
  return { dragProps, frameProps, moved };
}
