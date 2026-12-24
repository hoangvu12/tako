import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { usePointerRegion } from "../shared";
import { glide, ZOOM } from "./motion";
import { BAR, bringInto, distanceOutside, edgeUnder, placeChat, reachOf, resize, seatWherePut, type ChosenSize, type Direction, type Edges, type Seat, type Stand } from "./placement";
import type { PointBarBridge } from "./types";

const STARTS_AFTER = 4, RADIUS = { bar: 22.5, chat: 34.76 }, RING = 8;
const CLOSED = { width: 280 * ZOOM, height: 48 * ZOOM }, TOP = 50 * ZOOM;
const CURSOR: Record<Direction, string> = { n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", ne: "nesw-resize", sw: "nesw-resize", nw: "nwse-resize", se: "nwse-resize" };

interface At {
  x: number;
  y: number;
}

interface Press {
  id: number;
  from: At;
  box: Edges;
  direction: Direction | null;
  mayBeSelecting: boolean;
}

type Hold = { kind: "move"; corner: At; tallest: number } | { kind: "resize"; box: Edges; up: boolean; size: ChosenSize };

export interface FrameProps {
  bridge: PointBarBridge;
  shell: RefObject<HTMLDivElement | null>;
  label: string;
  isDark: boolean;
  ink: string | undefined;
  isChat: boolean;
  isClosing: boolean;
  reduced: boolean;
  bar: { width: number; height: number };
  work: Edges;
  area: Edges;
  seat: Seat;
  size: ChosenSize;
  onPut: (seat: Seat, size: ChosenSize) => void;
  onBack: () => void;
  children: ReactNode;
}

export function Frame({ bridge, shell, label, isDark, ink, isChat, isClosing, reduced, bar, work, area, seat, size, onPut, onBack, children }: FrameProps) {
  const point = useRef<HTMLDivElement>(null), press = useRef<Press | null>(null), isPressed = useRef(false);
  const [hold, setHold] = useState<Hold | null>(null);
  const [glideFrom, setGlideFrom] = useState<Edges | null>(null);
  const { height: contentHeight, node: chat, ref: content } = useHeight();
  const chosen = hold?.kind === "resize" ? hold.size : size;
  const rest = placeChat(seat, area, size);
  const width = !isChat ? bar.width * ZOOM : hold?.kind === "resize" ? hold.box.right - hold.box.left : rest.width;
  const tallest = hold?.kind === "move" ? hold.tallest : rest.height;
  const exact = !chosen.height ? undefined : hold?.kind === "resize" ? hold.box.bottom - hold.box.top : tallest;
  const height = isChat ? exact ?? contentHeight * ZOOM : bar.height * ZOOM;
  const stand = standNow();
  const shown = isClosing ? CLOSED : { width, height };
  const reach = reachOf(stand, isChat ? width : Math.max(width, Math.min(BAR.widest, area.right - stand.left)), isChat ? tallest : BAR.tallest);
  const isLoose = hold !== null || glideFrom !== null;

  function standNow(): Stand {
    if (hold?.kind === "resize") return { left: hold.box.left, edge: hold.up ? hold.box.bottom : hold.box.top, up: hold.up };
    if (hold) {
      const { left, top } = bringInto(work, { left: hold.corner.x, top: hold.corner.y, right: hold.corner.x + width, bottom: hold.corner.y + height });
      return { left, edge: top, up: false };
    }
    return isChat ? rest : { left: seat.left, edge: seat.up ? seat.bottom : seat.top, up: seat.up };
  }

  const tellReach = () => bridge.reach({ ...reach, x: reach.x - work.left, y: reach.y - work.top });
  useLayoutEffect(() => {
    if (!isLoose) tellReach();
  }, [isLoose, reach.x - work.left, reach.y - work.top, reach.width, reach.height]);

  const boxNow = (): Edges => {
    const { left, top, right, bottom } = shell.current!.getBoundingClientRect();
    return { left: onPixel(left) + work.left, top: onPixel(top) + work.top, right: onPixel(right) + work.left, bottom: onPixel(bottom) + work.top };
  };
  const radius = isChat ? RADIUS.chat : RADIUS.bar;

  const down = (event: PointerEvent) => {
    if (event.button !== 0 || isClosing || glideFrom) return;
    const box = boxNow(), x = event.clientX + work.left, y = event.clientY + work.top;
    if (distanceOutside(box, radius, x, y) > RING) return;
    isPressed.current = true;
    const direction = isChat ? edgeUnder(box, radius, x, y) : null, isOnTop = isChat && y < box.top + TOP, target = event.target as Element;
    if (!direction && !isEmptySpot(target, isOnTop)) return;
    press.current = { id: event.pointerId, from: { x: event.screenX, y: event.screenY }, box, direction, mayBeSelecting: !direction && !isOnTop && Boolean(target.closest(".point-list")) };
    bridge.reach(null);
  };
  const keepFocus = (event: MouseEvent) => {
    const target = event.target as Element;
    if ((press.current && !press.current.mayBeSelecting && !target.closest("textarea")) || target.closest("button") || !target.closest("textarea, input, .point-list")) event.preventDefault();
  };
  const move = (event: PointerEvent) => {
    if (isPressed.current && !event.buttons) letGo();
    const pressed = press.current;
    if (!pressed) {
      const direction = isChat && !isClosing && !event.buttons ? edgeUnder(boxNow(), radius, event.clientX + work.left, event.clientY + work.top) : null;
      document.documentElement.style.cursor = direction ? CURSOR[direction] : "";
      return;
    }
    const by = { x: event.screenX - pressed.from.x, y: event.screenY - pressed.from.y };
    if (!hold) {
      if (Math.hypot(by.x, by.y) < STARTS_AFTER) return;
      if (pressed.mayBeSelecting && !getSelection()!.isCollapsed) return letGo();
      shell.current!.setPointerCapture(pressed.id);
      bridge.put(true);
    }
    if (!pressed.direction && (event.clientX < 0 || event.clientY < 0 || event.clientX >= innerWidth || event.clientY >= innerHeight)) bridge.carry();
    flushSync(() => setHold(pressed.direction ? resizeHold(pressed.box, pressed.direction, by) : {
      kind: "move", corner: { x: pressed.box.left + by.x, y: pressed.box.top + by.y }, tallest: hold?.kind === "move" ? hold.tallest : rest.height,
    }));
  };
  const resizeHold = (from: Edges, direction: Direction, by: At): Hold => {
    const box = resize(from, direction, by, work);
    return {
      kind: "resize", box, up: direction.startsWith("n") || (!direction.startsWith("s") && (hold?.kind === "resize" ? hold.up : rest.up)),
      size: { ...size, ...(/[ew]/.test(direction) ? { width: box.right - box.left } : {}), ...(/[ns]/.test(direction) ? { height: box.bottom - box.top } : {}) },
    };
  };
  const letGo = () => {
    isPressed.current = false;
    if (!press.current) return;
    press.current = null;
    if (!hold) return tellReach();
    onPut(hold.kind === "resize" ? { ...boxNow(), up: hold.up } : seatWherePut(boxNow(), work, size), chosen);
    setHold(null);
  };
  const back = (event: MouseEvent) => {
    const target = event.target as Element, box = boxNow(), y = event.clientY + work.top;
    if (isClosing || glideFrom || distanceOutside(box, radius, event.clientX + work.left, y) > 0 || target.closest("button, textarea, input") || (isChat && y >= box.top + TOP)) return;
    onBack();
    if (reduced) return;
    bridge.reach(null);
    setGlideFrom(box);
  };

  const latest = useRef({ down, keepFocus, move, letGo, back });
  latest.current = { down, keepFocus, move, letGo, back };
  useEffect(() => {
    const listeners: Partial<Record<string, (event: never) => void>> = {
      pointerdown: (event: PointerEvent) => latest.current.down(event),
      mousedown: (event: MouseEvent) => latest.current.keepFocus(event),
      pointermove: (event: PointerEvent) => latest.current.move(event),
      pointerup: () => latest.current.letGo(),
      pointercancel: () => latest.current.letGo(),
      dblclick: (event: MouseEvent) => latest.current.back(event),
    };
    for (const [name, take] of Object.entries(listeners)) document.addEventListener(name, take as EventListener);
    return () => {
      for (const [name, take] of Object.entries(listeners)) document.removeEventListener(name, take as EventListener);
      document.documentElement.style.cursor = "";
    };
  }, []);
  usePointerRegion(bridge, (x, y) => isPressed.current || distanceOutside(boxNow(), radius, x + work.left, y + work.top) <= (isChat ? RING : 0), () => {}, () => {});
  useLayoutEffect(() => { if (isClosing) latest.current.letGo(); }, [isClosing]);

  useLayoutEffect(() => {
    if (!glideFrom) return;
    const running = glide(point.current!, shell.current!, {
      from: { left: glideFrom.left - work.left, top: (stand.up ? glideFrom.bottom : glideFrom.top) - work.top, width: glideFrom.right - glideFrom.left, height: glideFrom.bottom - glideFrom.top },
      to: { left: stand.left - work.left, top: stand.edge - work.top, width, height: isChat ? chat.current!.offsetHeight * ZOOM : height },
      onEnd: () => setGlideFrom(null),
    });
    return () => { for (const each of running) each.cancel(); };
  }, [glideFrom, work.left, work.top]);

  return (
    <div
      ref={point}
      className="point"
      data-dark={isDark || undefined}
      data-chat={isChat || undefined}
      data-closing={isClosing || undefined}
      data-up={stand.up || undefined}
      data-held={hold?.kind ?? (glideFrom ? "glide" : undefined)}
      style={{ "--bright": ink, "--zoom": ZOOM, left: stand.left - work.left, top: stand.edge - work.top } as CSSProperties}
    >
      <div ref={shell} className="point-shell" role="dialog" aria-label={label} style={shown}>
        <div className="point-zoomed">
          {isChat ? <div ref={content} className="point-chat" style={{ width: width / ZOOM, height: exact && exact / ZOOM, maxHeight: exact ? undefined : tallest / ZOOM }}>{children}</div> : children}
        </div>
      </div>
    </div>
  );
}

const onPixel = (dip: number) => Math.round(dip * devicePixelRatio) / devicePixelRatio;

function isEmptySpot(target: Element, isOnTop: boolean): boolean {
  const taken = target.closest(isOnTop ? "button" : "button, a, input, textarea, .point-row, .point-ask, .point-failure, .point-lost");
  return !taken || taken.matches(".point-who") || (taken.matches(".point-field textarea") && !(taken as HTMLTextAreaElement).value);
}

function useHeight() {
  const [height, setHeight] = useState(0);
  const node = useRef<HTMLElement | null>(null);
  const ref = useCallback((next: HTMLElement | null) => {
    node.current = next;
    if (!next) return;
    const read = () => setHeight(next.offsetHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(next);
    return () => watch.disconnect();
  }, []);
  return { height, node, ref };
}
