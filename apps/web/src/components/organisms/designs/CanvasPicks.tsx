import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { COMPOSER_FIELD, composerField } from "@/lib/composer-focus";
import type { Design } from "../../../../../../packages/shared/design/design";
import { pickOf } from "../../../../../../packages/shared/design/pick";
import type { Point, SeenPart } from "../../../../../../packages/shared/design-drawing/parts";
import { fadesUnless } from "@/components/organisms/mini-apps/PointedChips";
import { cornersOf, grown, partAt, partWithId, screenAt, screensInView, sideBySide, topRightOf } from "./hit";
import { pick, showCanvasOf, togglePick, unpickAll, usePicks } from "./picks";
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
const NUMBER_SIZE = 18;
const BETWEEN_NUMBERS = 2;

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

  const picked = useMemo(() => picks.flatMap(({ node, number }) => {
    const found = pickOf(design, node);
    return found ? [{ node, number, screen: found.screen.id }] : [];
  }), [picks, design]);
  const nodeAt = (event: Place): { node: string; screen: string } | null => {
    const point = pointAt(event), screen = point && screenAt(boxes, point);
    if (!screen) return null;
    const isOpen = picked.some((one) => one.screen === screen);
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

  useLayoutEffect(() => showCanvasOf(threadId, () => {
    const { clientWidth: width, clientHeight: height } = surface.current!;
    const screens = screensInView(boxes, view, { width, height });
    return screens.length ? { designId: design.id, revision: design.revision, screens } : undefined;
  }));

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
  const outlineOf = (node: string, screen: string) => grown((cornersOn(node, screen) ?? []).map(({ x, y }) => ({ x: (x - view.x) * view.zoom, y: (y - view.y) * view.zoom })), CLEAR_OF_THE_DRAWING);
  const marks = picked.map(({ node, number, screen }) => ({ node, number, outline: outlineOf(node, screen) })).filter(({ outline }) => outline.length);
  const numberPlaces = sideBySide(marks.map(({ outline }) => topRightOf(outline)), NUMBER_SIZE + BETWEEN_NUMBERS);
  return (
    <svg data-canvas-picks aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
      {next && <Mark outline={outlineOf(next.node, next.screen)} node={next.node} />}
      {marks.map(({ node, outline }) => <Mark key={node} outline={outline} node={node} isPicked />)}
      {marks.map(({ node, number }, index) => <MarkNumber key={node} number={number} at={numberPlaces[index]!} node={node} />)}
    </svg>
  );
}

function Mark({ outline, node, isPicked = false }: { outline: readonly Point[]; node: string; isPicked?: boolean }) {
  const points = outline.map(({ x, y }) => `${x},${y}`).join(" ");
  return (
    <g {...{ [isPicked ? "data-picked" : "data-pick-next"]: node }} fill="none" strokeLinejoin="round">
      <polygon points={points} className="stroke-white/80" strokeWidth={isPicked ? 4 : 3} />
      <polygon points={points} className={cn("stroke-accent-border", !isPicked && "opacity-70")} strokeWidth={isPicked ? 2 : 1} />
    </g>
  );
}

function MarkNumber({ number, at, node }: { number: number | null; at: Point; node: string }) {
  return (
    <g data-pick-number={node} transform={`translate(${at.x} ${at.y})`} className={fadesUnless(number !== null)}>
      <circle r={NUMBER_SIZE / 2} strokeWidth={1.5} className="fill-accent stroke-white/80" />
      <text textAnchor="middle" dominantBaseline="central" className="fill-(--color-accent-ink) text-[11px] font-semibold tabular-nums">{number ?? 1}</text>
    </g>
  );
}
