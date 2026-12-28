import type { DragEvent, PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { botListOf, type BotLists, type BotMove } from "@/lib/sidebar-bot-drop";
import {
  autoScrollStep, clampLift, landingTop, pressStep, releaseMove, reorderShifts, reorderTarget, sameTarget, SLIDE_EASE, SLIDE_MS, TOUCH_HOLD_MS,
  type Press, type ReorderShifts, type ReorderSnapshot, type ReorderTarget,
} from "@/lib/sidebar-reorder";

export interface ArrangedBots {
  enabled: boolean;
  lists: BotLists;
  ranks: ReadonlyMap<string, number> | null;
}

export interface LiftHost {
  arranged: () => ArrangedBots;
  move: (botId: string, move: BotMove) => void;
  showLifted: (botId: string | null) => void;
  showInto: (list: string | null) => void;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const LIFT_SCALE = "1.02";
const refuseImageDrag = (event: DragEvent<HTMLElement>) => event.preventDefault();

function swallowClick(held: boolean) {
  const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  const release = () => window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  window.addEventListener("click", swallow, true);
  if (!held) return release();
  const up = () => { window.removeEventListener("pointerup", up, true); release(); };
  window.addEventListener("pointerup", up, true);
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

type Session = {
  botId: string;
  wrapper: HTMLElement;
  scroller: HTMLElement;
  view: { top: number; bottom: number; left: number; width: number };
  snapshot: ReorderSnapshot;
  rowEls: Map<string, HTMLElement>;
  zoneEls: Map<string, HTMLElement>;
  originTop: number;
  height: number;
  grab: number;
  clientY: number;
  target: ReorderTarget | null;
  shifts: ReorderShifts;
  line: HTMLElement;
  frame: number;
  held: boolean;
  restore: () => void;
};

export function createBotLift(host: LiftHost) {
  let session: Session | null = null;
  let settling = false;
  let pending: (() => void) | null = null;

  const paint = (s: Session, animate: boolean) => {
    const slide = animate && !reducedMotion() ? `transform ${SLIDE_MS}ms ${SLIDE_EASE}` : "none";
    for (const [id, element] of s.rowEls) {
      if (id === s.botId) continue;
      element.style.transition = slide;
      const shift = s.shifts.rows.get(id) ?? 0;
      element.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : "";
    }
    for (const [id, element] of s.zoneEls) {
      element.style.transition = slide;
      const shift = s.shifts.zones.get(id) ?? 0;
      element.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : "";
    }
  };
  const own = (s: Session, top: number) => top - s.originTop - (s.shifts.zones.get(zoneIdOf(s, s.botId)) ?? 0);
  const zoneIdOf = (s: Session, botId: string) => {
    const list = s.snapshot.rows.find((row) => row.id === botId)?.list;
    return s.snapshot.zones.find((zone) => zone.list === list)?.id ?? "";
  };
  const placeLine = (s: Session) => {
    const land = landingTop(s.snapshot, s.botId, s.target, s.shifts);
    const y = land === null ? null : land - s.snapshot.gap / 2 - 1 - s.scroller.scrollTop + s.view.top;
    const shown = y !== null && y > s.view.top && y < s.view.bottom;
    s.line.style.opacity = shown ? "1" : "0";
    if (shown) s.line.style.transform = `translate3d(${s.view.left + 8}px, ${y}px, 0)`;
  };

  const frame = () => {
    const s = session;
    if (!s) return;
    const step = autoScrollStep(s.clientY, s.view.top, s.view.bottom);
    if (step) s.scroller.scrollTop += step;
    const contentY = s.clientY - s.view.top + s.scroller.scrollTop;
    const top = clampLift(contentY - s.grab, s.height, s.snapshot.zones);
    const target = reorderTarget(s.snapshot, host.arranged().lists, s.botId, top + s.height / 2, host.arranged().ranks ?? undefined);
    if (!sameTarget(target, s.target)) {
      s.target = target;
      s.shifts = reorderShifts(s.snapshot, s.botId, target);
      paint(s, true);
      host.showInto(target?.folded ? target.list : null);
    }
    s.wrapper.style.transform = `translate3d(0, ${own(s, top)}px, 0)`;
    placeLine(s);
    s.frame = requestAnimationFrame(frame);
  };

  const end = () => {
    const s = session;
    if (!s) return null;
    cancelAnimationFrame(s.frame);
    session = null;
    swallowClick(s.held);
    return s;
  };

  const settle = (cancelled: boolean) => {
    const s = end();
    if (!s) return;
    settling = true;
    const lists = host.arranged().lists;
    const move = host.arranged().enabled ? releaseMove(lists, s.botId, s.target, cancelled) : null;
    if (!move) s.shifts = reorderShifts(s.snapshot, s.botId, null);
    const land = move ? landingTop(s.snapshot, s.botId, s.target, s.shifts) : null;
    const animate = !reducedMotion();
    paint(s, true);
    s.line.style.opacity = "0";
    s.wrapper.style.transition = animate ? `transform ${SLIDE_MS}ms ${SLIDE_EASE}, scale ${SLIDE_MS}ms ${SLIDE_EASE}` : "none";
    s.wrapper.style.transform = land !== null ? `translate3d(0, ${own(s, land)}px, 0)` : "";
    s.wrapper.style.scale = "";
    const done = () => {
      flushSync(() => {
        if (move) host.move(s.botId, move);
        host.showLifted(null);
        host.showInto(null);
      });
      s.restore();
      settling = false;
    };
    if (animate) window.setTimeout(done, SLIDE_MS); else done();
  };

  const lift = (press: { wrapper: HTMLElement; botId: string; pointerId: number; clientY: number }) => {
    const scroller = scrollerOf(press.wrapper);
    const { lists } = host.arranged();
    if (!scroller || !host.arranged().enabled || botListOf(lists, press.botId) === undefined) return;
    const box = scroller.getBoundingClientRect();
    const toContent = (y: number) => y - box.top + scroller.scrollTop;
    const zoneEls = new Map<string, HTMLElement>(), rowEls = new Map<string, HTMLElement>();
    const zones = [...scroller.querySelectorAll<HTMLElement>("[data-sidebar-section-id]")].map((element) => {
      const rect = element.getBoundingClientRect(), id = element.dataset.sidebarSectionId!;
      zoneEls.set(id, element);
      return { id, list: element.hasAttribute("data-bot-drop-list") ? element.getAttribute("data-bot-drop-list") : null, top: toContent(rect.top), bottom: toContent(rect.bottom) };
    });
    const rows = [...scroller.querySelectorAll<HTMLElement>("[data-bot-reorder-row]")].flatMap((element) => {
      const id = element.dataset.botReorderRow!, list = botListOf(lists, id);
      if (list === undefined) return [];
      const rect = element.getBoundingClientRect();
      rowEls.set(id, element);
      return [{ id, list, top: toContent(rect.top), height: rect.height }];
    });
    const dragged = rows.find((row) => row.id === press.botId);
    if (!dragged) return;
    const mine = rows.filter((row) => row.list === dragged.list);
    const gap = mine.length > 1 ? Math.max(0, mine[1]!.top - (mine[0]!.top + mine[0]!.height)) : 4;
    const line = document.createElement("div");
    line.setAttribute("aria-hidden", "true");
    line.dataset.botDropLine = "";
    line.className = "pointer-events-none fixed left-0 top-0 z-[60] h-0.5 rounded-full bg-accent";
    Object.assign(line.style, { width: `${Math.max(0, box.width - 16)}px`, opacity: "0", transition: reducedMotion() ? "none" : "opacity 120ms ease" });
    document.body.append(line);
    const root = document.documentElement, body = document.body;
    const before = { cursor: root.style.cursor, select: body.style.userSelect };
    root.style.cursor = "grabbing";
    body.style.userSelect = "none";
    window.getSelection()?.removeAllRanges();
    const onMove = (event: PointerEvent) => { if (event.pointerId === press.pointerId && session) session.clientY = event.clientY; };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== press.pointerId) return;
      if (session) session.held = false;
      settle(event.type === "pointercancel");
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); settle(true); } };
    const onBlur = () => { if (session) session.held = false; settle(true); };
    const keepListFromScrolling = (event: TouchEvent) => { if (event.cancelable) event.preventDefault(); };
    const keepLongPressMenuShut = (event: Event) => event.preventDefault();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("contextmenu", keepLongPressMenuShut, true);
    document.addEventListener("touchmove", keepListFromScrolling, { passive: false });
    try { press.wrapper.setPointerCapture(press.pointerId); } catch {}
    const restore = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("touchmove", keepListFromScrolling);
      window.setTimeout(() => window.removeEventListener("contextmenu", keepLongPressMenuShut, true), 0);
      try { press.wrapper.releasePointerCapture(press.pointerId); } catch {}
      for (const element of [...rowEls.values(), ...zoneEls.values()]) Object.assign(element.style, { transition: "", transform: "", scale: "" });
      line.remove();
      root.style.cursor = before.cursor;
      body.style.userSelect = before.select;
    };
    const s: Session = {
      botId: press.botId, wrapper: press.wrapper, scroller,
      view: { top: box.top, bottom: box.bottom, left: box.left, width: box.width },
      snapshot: { rows, zones, gap }, rowEls, zoneEls, originTop: dragged.top, height: dragged.height,
      grab: toContent(press.clientY) - dragged.top, clientY: press.clientY, target: null, shifts: reorderShifts({ rows, zones, gap }, press.botId, null), line, frame: 0, held: true, restore,
    };
    session = s;
    s.target = reorderTarget(s.snapshot, lists, s.botId, dragged.top + dragged.height / 2, host.arranged().ranks ?? undefined);
    s.shifts = reorderShifts(s.snapshot, s.botId, s.target);
    press.wrapper.style.transition = reducedMotion() ? "none" : `scale ${SLIDE_MS}ms ${SLIDE_EASE}`;
    if (!reducedMotion()) press.wrapper.style.scale = LIFT_SCALE;
    host.showLifted(press.botId);
    s.frame = requestAnimationFrame(frame);
  };

  return {
    stop: () => {
      pending?.();
      const stopped = end();
      if (!stopped) return;
      stopped.restore();
      host.showLifted(null);
      host.showInto(null);
    },
    row: (botId: string) => ({
      onDragStart: refuseImageDrag,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || session || settling || pending) return;
        if (!host.arranged().enabled || botListOf(host.arranged().lists, botId) === undefined) return;
        if ((event.target as HTMLElement).closest("button, input, textarea, [data-bot-actions]")) return;
        const wrapper = event.currentTarget;
        const pointerId = event.pointerId;
        const press: Press = { kind: event.pointerType === "touch" ? "touch" : "mouse", x: event.clientX, y: event.clientY, at: performance.now() };
        let clientY = event.clientY;
        let timer = 0;
        const stop = () => {
          window.clearTimeout(timer);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", stop);
          window.removeEventListener("pointercancel", stop);
          pending = null;
        };
        const begin = () => { stop(); lift({ wrapper, botId, pointerId, clientY }); };
        const onMove = (move: PointerEvent) => {
          if (move.pointerId !== pointerId) return;
          clientY = move.clientY;
          const next = pressStep(press, move.clientX, move.clientY, performance.now());
          if (next === "abandon") stop();
          else if (next === "drag") begin();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
        if (press.kind === "touch") timer = window.setTimeout(begin, TOUCH_HOLD_MS);
        pending = stop;
      },
    }),
  };
}
