import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { COMPOSER_FIELD, composerField } from "@/lib/composer-focus";
import type { Design } from "../../../../../packages/shared/design/design";
import { pickOf } from "../../../../../packages/shared/design/pick";
import type { Point, SeenPart } from "../../../../../packages/shared/design-drawing/parts";
import { cornersOf, grown, partAt, partWithId, screenAt } from "./hit";
import { pick, togglePick, unpickAll, usePicks } from "./picks";
import type { DesignBox, DesignRenderer, DesignView } from "./renderer";
import { DRAG_FROM } from "./use-canvas-view";

interface CanvasPicksProps {
  surface: RefObject<HTMLElement | null>;
  design: Design;
  renderer: DesignRenderer;
  boxes: ReadonlyMap<string, DesignBox>;
  view: DesignView;
  pointAt(event: { clientX: number; clientY: number }): Point | null;
  threadId: string;
}

const CLEAR_OF_THE_DRAWING = 3;

type Place = Pick<MouseEvent, "clientX" | "clientY">;

const isOnControl = (event: Event) => (event.target as Element).closest("button") !== null;
const chatTakesMessages = () => document.querySelector(COMPOSER_FIELD) !== null;

export function CanvasPicks({ surface, design, renderer, boxes, view, pointAt, threadId }: CanvasPicksProps) {
  const picks = usePicks(threadId, design.id);
  const [pointer, setPointer] = useState<Place | null>(null);

  const partsOf = useMemo(() => {
    const known = new Map<string, SeenPart>();
    return (screen: string): SeenPart => {
      const parts = known.get(screen) ?? renderer.parts(design, screen);
      known.set(screen, parts);
      return parts;
    };
  }, [design, renderer, boxes]);
  const cornersOn = (node: string, screen: string) => (node === screen ? cornersOf(boxes.get(screen)!) : partWithId(node, partsOf(screen))?.cornersOnCanvas);

  const picked = useMemo(() => picks.flatMap(({ node }) => pickOf(design, node) ?? []), [picks, design]);
  const nodeAt = (event: Place): { node: string; screen: string } | null => {
    const point = pointAt(event), screen = point && screenAt(boxes, point);
    if (!screen) return null;
    const isOpen = picked.some((one) => one.screen.id === screen);
    return { screen, node: isOpen ? partAt(point, partsOf(screen))?.node.id ?? screen : screen };
  };

  const click = useRef<(event: MouseEvent, byTouch: boolean) => void>(() => undefined);
  useLayoutEffect(() => {
    click.current = (event, byTouch) => {
      const hit = nodeAt(event);
      if (!hit && event.shiftKey) return;
      if (!hit) return unpickAll(threadId, design.id);
      (event.shiftKey ? togglePick : pick)(threadId, design, hit.node);
      if (!byTouch) composerField()?.focus({ preventScroll: true });
    };
  });

  useEffect(() => {
    const el = surface.current!;
    let pressed: PointerEvent | undefined, dragged = false;
    const onPress = (event: PointerEvent) => { pressed = event; dragged = false; };
    const onMove = (event: PointerEvent) => {
      if (pressed && event.buttons && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) >= DRAG_FROM) dragged = true;
      const isHovering = event.pointerType === "mouse" && !event.buttons && !isOnControl(event) && chatTakesMessages();
      setPointer(isHovering ? { clientX: event.clientX, clientY: event.clientY } : null);
    };
    const onLeave = () => setPointer(null);
    const onClick = (event: MouseEvent) => {
      const isSecondOfDouble = event.detail > 1;
      if (!dragged && !isSecondOfDouble && !isOnControl(event) && chatTakesMessages()) click.current(event, pressed?.pointerType === "touch");
    };
    el.addEventListener("pointerdown", onPress);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick);
    return () => {
      el.removeEventListener("pointerdown", onPress);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("click", onClick);
    };
  }, [surface]);

  const under = pointer && nodeAt(pointer);
  const next = under && !picked.some(({ node }) => node === under.node) ? under : null;
  const inView = (corners: Point[] = []) => grown(corners.map(({ x, y }) => ({ x: (x - view.x) * view.zoom, y: (y - view.y) * view.zoom })), CLEAR_OF_THE_DRAWING).map(({ x, y }) => `${x},${y}`).join(" ");
  return (
    <svg data-canvas-picks aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
      {next && <Mark points={inView(cornersOn(next.node, next.screen))} node={next.node} />}
      {picked.map(({ node, screen }) => <Mark key={node} points={inView(cornersOn(node, screen.id))} node={node} isPicked />)}
    </svg>
  );
}

function Mark({ points, node, isPicked = false }: { points: string; node: string; isPicked?: boolean }) {
  if (!points) return null;
  return (
    <g {...{ [isPicked ? "data-picked" : "data-pick-next"]: node }} fill="none" strokeLinejoin="round">
      <polygon points={points} className="stroke-white/80" strokeWidth={isPicked ? 4 : 3} />
      <polygon points={points} className={cn("stroke-accent-border", !isPicked && "opacity-70")} strokeWidth={isPicked ? 2 : 1} />
    </g>
  );
}
