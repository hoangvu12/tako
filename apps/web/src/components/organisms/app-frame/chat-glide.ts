import { glidingElements, settleTranscriptBeforeMeasuring } from "@/lib/transcript-place";
import { copyOf, LEFTOVER_FADE_MS, morphLayer, opacityOf, type Glide, type GlidePart } from "./glide";

type Size = { width: number; height: number };

interface Piece {
  el: HTMLElement | SVGElement;
  box: DOMRect;
  visibleSize: Size;
  layoutSize: Size;
  radius: string;
  opacity: number;
  fadingOldLook: { size: Size; opacity: number } | null;
}

const resizing = new Map<Element, { cutFrom: Size | null; clock: Animation; oldLook: { copy: HTMLElement; size: Size } | null }>();

const PAINTED = "img, svg, canvas, video, iframe, button, input, textarea, hr, table, pre";
const TRANSPARENT = /^transparent$|[,/]\s*0\)$/;
const BOX = ["backgroundColor", "backgroundImage", "borderRadius", "borderWidth", "borderStyle", "borderColor", "boxShadow"] as const;
const UNBOXED = { backgroundColor: "transparent", backgroundImage: "none", borderColor: "transparent", boxShadow: "none" };
const UNCOPYABLE = "iframe, video, textarea, input";

const hasBox = (style: CSSStyleDeclaration) =>
  !TRANSPARENT.test(style.backgroundColor) || style.backgroundImage !== "none" || style.boxShadow !== "none" || parseFloat(style.borderTopWidth) > 0;

function paints(el: Element, style: CSSStyleDeclaration): boolean {
  return el.matches(PAINTED) || hasBox(style) || [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim());
}

function piecesOf(rows: HTMLElement, view: HTMLElement): Piece[] {
  const { top, bottom } = view.getBoundingClientRect();
  const reach = (bottom - top) * 1.5;
  const found: Piece[] = [];
  const visit = (el: Element) => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || el.hasAttribute("data-morph-layer")) return;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return;
    if (style.display !== "contents") {
      const box = el.getBoundingClientRect();
      if (box.height && (box.bottom < top - reach || box.top > bottom + reach)) return;
      const change = resizing.get(el);
      if (style.opacity === "0" && !change) return;
      if (change || paints(el, style)) {
        if (box.width) {
          found.push({
            el, box, visibleSize: visibleSizeOf(el, box), layoutSize: el instanceof HTMLElement ? { width: el.offsetWidth, height: el.offsetHeight } : box,
            radius: style.borderRadius, opacity: change ? opacityOf(el) : 1,
            fadingOldLook: change?.oldLook ? { size: change.oldLook.size, opacity: opacityOf(change.oldLook.copy) } : null,
          });
        }
        return;
      }
    }
    for (const child of el.children) visit(child);
  };
  for (const child of rows.children) visit(child);
  return found;
}

function visibleSizeOf(el: Element, box: Size): Size {
  const change = resizing.get(el);
  if (!change?.cutFrom) return box;
  const { cutFrom: from, clock } = change;
  const progress = clock.effect?.getComputedTiming().progress ?? 1;
  return { width: from.width + (box.width - from.width) * progress, height: from.height + (box.height - from.height) * progress };
}

const sameSize = (a: Size, b: Size) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
const sameShape = (a: Size, b: Size) => Math.abs((a.width * b.height) / (b.width * a.height) - 1) < 0.1;

function oldLookOf(el: HTMLElement | SVGElement, size: Size): HTMLElement | null {
  if (!(el instanceof HTMLElement) || el.matches(UNCOPYABLE) || el.querySelector(UNCOPYABLE)) return null;
  const copy = copyOf(el);
  for (const node of [copy, ...copy.querySelectorAll("[id]")]) node.removeAttribute("id");
  Object.assign(copy.style, { position: "absolute", margin: "0", boxSizing: "border-box", width: `${size.width}px`, height: `${size.height}px`, minWidth: "0", maxWidth: "none" });
  return copy;
}

function plateOf(el: Element): HTMLElement | null {
  const style = getComputedStyle(el);
  if (!hasBox(style)) return null;
  const plate = document.createElement("div");
  for (const name of BOX) plate.style[name] = style[name];
  Object.assign(plate.style, { position: "absolute", left: "0", top: "0", boxSizing: "border-box" });
  return plate;
}

interface Move { piece: Piece; box: DOMRect; atEnd: boolean; dx: number; dy: number }
interface Layers { over: HTMLElement; under: HTMLElement; home: DOMRect }

function fadeOut(glide: Glide, copy: HTMLElement, from: number) {
  glide.play(copy, [{ opacity: from }, { opacity: 0 }], { duration: LEFTOVER_FADE_MS, easing: "linear", fill: "forwards" });
}

const seenOf = (oldLook: Piece["fadingOldLook"], box: Size) => (oldLook && sameSize(oldLook.size, box) ? oldLook.opacity : 0);

function rescale(glide: Glide, { piece, box, atEnd, dx, dy }: Move, { over, home }: Layers) {
  const { el, visibleSize, layoutSize } = piece;
  const start = dx + (atEnd ? box.width - visibleSize.width : 0);
  const look = (own: Size, to: Size, x: number, y: number) => ({ transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scale(${to.width / own.width}, ${to.height / own.height})` });
  const clock = glide.play(el, [look(box, visibleSize, start, dy), look(box, box, 0, 0)]);
  const copy = oldLookOf(el, layoutSize);
  if (copy) {
    Object.assign(copy.style, { left: `${box.left - home.left}px`, top: `${box.top - home.top}px` });
    over.append(copy);
    glide.play(copy, [look(layoutSize, visibleSize, start, dy), look(layoutSize, box, 0, 0)], { fill: "forwards" });
    fadeOut(glide, copy, 1 - seenOf(piece.fadingOldLook, box));
  }
  return { cutFrom: null, clock, oldLook: copy && { copy, size: layoutSize } };
}

function rewrap(glide: Glide, { piece, box, atEnd, dx, dy }: Move, { over, under, home }: Layers) {
  const { el, visibleSize, layoutSize, radius } = piece;
  const look = (own: Size, to: Size, x: number, y: number) => ({
    transform: `translate(${x}px, ${y}px)`,
    clipPath: `inset(0px ${atEnd ? 0 : own.width - to.width}px ${own.height - to.height}px ${atEnd ? own.width - to.width : 0}px round ${radius})`,
  });
  const plate = plateOf(el);
  if (plate) {
    under.append(plate);
    const left = box.left - home.left, top = box.top - home.top;
    glide.play(plate, [
      { transform: `translate(${left + dx + (atEnd ? box.width - visibleSize.width : 0)}px, ${top + dy}px)`, width: `${visibleSize.width}px`, height: `${visibleSize.height}px` },
      { transform: `translate(${left}px, ${top}px)`, width: `${box.width}px`, height: `${box.height}px` },
    ], { fill: "forwards" });
    glide.play(el, [UNBOXED, UNBOXED]);
  }
  const clock = glide.play(el, [look(box, visibleSize, dx, dy), look(box, box, 0, 0)]);
  const copy = oldLookOf(el, layoutSize);
  if (copy) {
    Object.assign(copy.style, { left: `${(atEnd ? box.right - layoutSize.width : box.left) - home.left}px`, top: `${box.top - home.top}px`, ...(plate ? UNBOXED : {}) });
    over.append(copy);
    glide.play(copy, [look(layoutSize, visibleSize, dx, dy), look(layoutSize, box, 0, 0)], { fill: "forwards" });
    fadeOut(glide, copy, piece.opacity);
    glide.play(el, [{ opacity: seenOf(piece.fadingOldLook, box) }, { opacity: 1 }], { duration: LEFTOVER_FADE_MS, easing: "linear" });
  }
  return { cutFrom: visibleSize, clock, oldLook: copy && { copy, size: layoutSize } };
}

export function chatPart(): GlidePart | null {
  const main = document.querySelector<HTMLElement>("main");
  if (!main) return null;
  const from = main.getBoundingClientRect();
  const bars = [...main.querySelectorAll<HTMLElement>("[data-glass-bar='top'], [data-grok-inset]")].map((el) => ({ el, from: el.getBoundingClientRect() }));
  const rows = main.querySelector<HTMLElement>("[data-simple-rows]");
  const scroller = rows?.closest<HTMLElement>(".glass-scroller");
  const pieces = rows && scroller ? piecesOf(rows, scroller) : [];

  return {
    beforeCommit(glide) {
      if (!rows?.parentElement) return;
      holdStyle(glide, rows.parentElement, { overflowY: "clip" });
      holdStyle(glide, rows, { isolation: "isolate" });
      rows.setAttribute("data-rows-glide", "");
      glide.onEnd(() => rows.removeAttribute("data-rows-glide"));
    },
    afterCommit(glide) {
      const to = main.getBoundingClientRect();
      const slide = from.left - to.left;
      if (scroller) {
        keepOldWidthVisible(glide, scroller, from.width - to.width);
        settleTranscriptBeforeMeasuring(scroller);
      }
      const room = rows?.getBoundingClientRect();
      const view = scroller?.getBoundingClientRect();
      const moves = pieces.filter(({ el }) => el.isConnected).map((piece) => ({ piece, box: piece.el.getBoundingClientRect() }));
      const barsTo = bars.map(({ el }) => el.getBoundingClientRect());

      bars.forEach((bar, index) => {
        const end = barsTo[index]!;
        const moved = bar.from.left - from.left - (end.left - to.left);
        if (Math.abs(moved) < 0.5 && Math.abs(bar.from.width - end.width) < 0.5) return;
        const place = (box: DOMRect, chat: DOMRect): Keyframe => ({ left: `${box.left - chat.left}px`, right: "auto", width: `${box.width}px`, maxWidth: "none", marginLeft: "0px", marginRight: "0px" });
        glide.play(bar.el, [place(bar.from, from), place(end, to)]);
      });
      if (rows && room && view) {
        const layers = { over: morphLayer({ left: "0", width: "100%", height: "100%" }), under: morphLayer({ left: "0", width: "100%", height: "100%", zIndex: "-1" }), home: room };
        glide.layer(rows, layers.over);
        glide.layer(rows, layers.under);
        for (const { piece, box } of moves) {
          const seen = (at: DOMRect) => at.bottom > view.top && at.top < view.bottom;
          if (!box.width || !(seen(piece.box) || seen(box))) continue;
          const atEnd = room.right - box.right < box.left - room.left - 1;
          const dx = (atEnd ? piece.box.right - box.right : piece.box.left - box.left) - slide;
          const dy = piece.box.top - box.top;
          if (!sameSize(piece.visibleSize, box)) {
            resizing.set(piece.el, (sameShape(piece.visibleSize, box) ? rescale : rewrap)(glide, { piece, box, atEnd, dx, dy }, layers));
            glide.onEnd(() => resizing.delete(piece.el));
          }
          else if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) glide.play(piece.el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }]);
          else continue;
          glidingElements.add(piece.el);
          glide.onEnd(() => glidingElements.delete(piece.el));
        }
      }
      if (Math.abs(slide) > 0.5) glide.play(main, [{ transform: `translateX(${slide}px)` }, { transform: "none" }]);
    },
  };
}

function keepOldWidthVisible(glide: Glide, scroller: HTMLElement, narrowerBy: number) {
  if (narrowerBy <= 0) return;
  holdStyle(glide, scroller, { marginRight: `${-narrowerBy}px`, paddingRight: `${parseFloat(getComputedStyle(scroller).paddingRight) + narrowerBy}px` });
}

function holdStyle(glide: Glide, el: HTMLElement, style: Partial<Record<"overflowY" | "isolation" | "marginRight" | "paddingRight", string>>) {
  Object.assign(el.style, style);
  glide.onEnd(() => { for (const name of Object.keys(style)) el.style[name as keyof typeof style] = ""; });
}
