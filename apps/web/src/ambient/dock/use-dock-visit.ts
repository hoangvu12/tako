import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { isFresh } from "../seen";
import { usePointerRegion } from "../shared";
import type { AmbientBot, AmbientBridge } from "../types";
import { createEdgeIntent } from "./edge-intent";

export const CARD_LEAVE_MS = 300;
export const HIDE_MS = 730;
export const DWELL_MS = 450;
const NUDGE_PX = 6;
const PEEK_MS = 3_600;

type Timer = ReturnType<typeof setTimeout> | undefined;
type AtPoint = (x: number, y: number) => boolean;

export interface DockArea {
  isOnCard: AtPoint;
  isNear: AtPoint;
  isDrawn: AtPoint;
}

export function usePeek(bots: readonly AmbientBot[] | null, seen: ReadonlySet<string>): boolean {
  const [isPeeking, setIsPeeking] = useState(false);
  const callingNow = bots?.filter((bot) => !bot.quiet && (bot.status === "needs-you" || (bot.status === "error" && isFresh(bot, seen)))).map(({ id }) => id).join(",");
  const before = useRef<ReadonlySet<string> | null>(null);
  const timer = useRef<Timer>(undefined);
  useEffect(() => {
    if (callingNow === undefined) return;
    const was = before.current, calling = callingNow.split(",").filter(Boolean);
    before.current = new Set(calling);
    if (!was || calling.every((id) => was.has(id))) return;
    setIsPeeking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIsPeeking(false), PEEK_MS);
  }, [callingNow]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return isPeeking;
}

export function useDockVisit(bridge: AmbientBridge, { area, isDragging, isPeeking }: { area: RefObject<DockArea>; isDragging: RefObject<boolean>; isPeeking: boolean }) {
  const [isOut, setIsOut] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [card, setCard] = useState<string | null>(null);
  const slidOut = isOut || isPeeking || isPinned || card !== null;
  const now = useRef({ slidOut, isPinned, isCardShown: false });
  now.current = { slidOut, isPinned, isCardShown: card !== null };

  const hasChosen = useRef(false);
  const landed = useRef<{ x: number; y: number; id: string } | null>(null);
  const under = useRef<string | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const isByKeyboard = useRef(false);
  const dwell = useRef<Timer>(undefined), cardLeave = useRef<Timer>(undefined), hide = useRef<Timer>(undefined);

  const show = (id: string) => {
    clearTimeout(dwell.current);
    clearTimeout(cardLeave.current);
    hasChosen.current = true;
    setCard(id);
  };
  const letCardGo = () => {
    clearTimeout(dwell.current);
    clearTimeout(cardLeave.current);
    cardLeave.current = setTimeout(() => { if (!now.current.isPinned) setCard(null); }, CARD_LEAVE_MS);
  };
  const comeOut = () => { clearTimeout(hide.current); setIsOut(true); };
  const endVisit = () => {
    setIsOut(false);
    hasChosen.current = false;
    landed.current = null;
  };
  const [intent] = useState(() => createEdgeIntent(comeOut));

  const consider = (x: number, y: number) => {
    if (area.current.isOnCard(x, y)) { clearTimeout(cardLeave.current); return; }
    const id = under.current;
    if (!id) {
      if (now.current.isCardShown) letCardGo(); else clearTimeout(dwell.current);
      return;
    }
    clearTimeout(cardLeave.current);
    const at = landed.current;
    const isMoreThanLanding = at !== null && (at.id !== id || Math.hypot(x - at.x, y - at.y) > NUDGE_PX);
    if (hasChosen.current || now.current.isCardShown || isMoreThanLanding) { show(id); return; }
    if (at) return;
    landed.current = { x, y, id };
    clearTimeout(dwell.current);
    dwell.current = setTimeout(() => { if (under.current) show(under.current); }, DWELL_MS);
  };

  const isInside = usePointerRegion(bridge, {
    isNear: (x, y) => area.current.isNear(x, y),
    isDrawn: (x, y) => area.current.isDrawn(x, y),
    onEnter: () => { if (slidOut) comeOut(); },
    onLeave: () => {
      clearTimeout(hide.current);
      intent.reset();
      under.current = null;
      letCardGo();
      hide.current = setTimeout(() => { if (!isDragging.current) endVisit(); }, HIDE_MS);
    },
  });

  const onMove = useEffectEvent(({ clientX: x, clientY: y, buttons }: MouseEvent) => {
    pointer.current = { x, y };
    intent.point({ x, y, inZone: isInside.current && !slidOut, buttons });
    if (isInside.current && slidOut) consider(x, y);
  });
  const isPressOnSliver = useEffectEvent(() => isInside.current && !slidOut);
  useEffect(() => {
    let swallowsClick = false;
    const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    const press = (event: PointerEvent) => {
      swallowsClick = isPressOnSliver();
      if (!swallowsClick) return;
      intent.press();
      swallow(event);
    };
    const click = (event: MouseEvent) => {
      if (swallowsClick) swallow(event);
      swallowsClick = false;
    };
    const move = (event: MouseEvent) => onMove(event);
    document.addEventListener("mousemove", move, { passive: true });
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("click", click, true);
    };
  }, [intent]);
  useEffect(() => () => {
    intent.dispose();
    for (const timer of [hide, dwell, cardLeave]) clearTimeout(timer.current);
  }, [intent]);

  useEffect(() => {
    const onKey = ({ key }: KeyboardEvent) => { if (key === "Tab" || key.startsWith("Arrow")) isByKeyboard.current = true; };
    const onPress = () => { isByKeyboard.current = false; };
    const onFocus = () => {
      if (!isInside.current) intent.quiet();
      bridge.trace?.("window-focus", `inside=${isInside.current}`);
    };
    const onBlur = () => {
      intent.quiet();
      isByKeyboard.current = false;
      setIsPinned(false);
      bridge.typing?.(false);
      dropFocus();
      if (isInside.current) return;
      setCard(null);
      endVisit();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPress, true);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [bridge, isInside, intent]);

  const traced = useRef<{ slidOut: boolean; card: string | null }>({ slidOut: false, card: null });
  useEffect(() => {
    if (traced.current.slidOut !== slidOut) bridge.trace?.(slidOut ? "state-column-out" : "state-column-closing", `out=${isOut} peek=${isPeeking} pinned=${isPinned}`);
    if (traced.current.card !== card) bridge.trace?.(card ? "state-card" : "state-card-closing", card ? "a bot" : "");
    traced.current = { slidOut, card };
  }, [slidOut, card, isOut, isPeeking, isPinned, bridge]);

  const pin = useCallback((isHeld: boolean) => { setIsPinned(isHeld); bridge.typing?.(isHeld); }, [bridge]);
  return {
    card, slidOut, pin,
    pointAt: (id: string | null) => {
      under.current = id;
      const { isCardShown } = now.current;
      if (id && (hasChosen.current || isCardShown)) show(id);
      else if (!id && isCardShown && !area.current.isOnCard(pointer.current.x, pointer.current.y)) letCardGo();
    },
    focusOn: (id: string) => { if (isByKeyboard.current) show(id); },
    putCardAway: () => setCard(null),
    putAway: () => {
      pin(false);
      setCard(null);
      setIsOut(false);
      dropFocus();
    },
  };
}

const dropFocus = () => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); };
