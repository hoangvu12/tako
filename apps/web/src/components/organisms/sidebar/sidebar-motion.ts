import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { motionReduced } from "@/lib/ghost-exit";
import { glideColumns, joinColumnGlide } from "@/components/organisms/app-frame/column-glide";
import { copyOf, EASE_OUT, GLIDE_MS, LEFTOVER_FADE_MS, morphLayer, opacityOf, type GlidePart } from "@/components/organisms/app-frame/glide";

/** A bot that moves up on activity slides to its new place, and the rows it passes slide a slot to make room (FLIP over
 * 300ms on the out curve, the layout spring's feel with no bounce). Only lists that order themselves move this way:
 * a draggable list keeps the order it was given, and a drop or a keyboard move lands where it is put. Rows share a
 * height in a list, so a row's old place is where the row now at its old index sits. Searching changes rows at once. */
export function useActivityReorder(root: RefObject<HTMLElement | null>, enabled: boolean) {
  const last = useRef<Map<Element, string[]>>(new Map());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const next = new Map<Element, string[]>();
    for (const row of el.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")) {
      const box = row.parentElement;
      const list = box?.parentElement;
      if (!box || !list || box.hasAttribute("data-bot-reorder-row")) continue;
      const ids = next.get(list) ?? [];
      ids.push(row.dataset.sidebarBotRow ?? "");
      next.set(list, ids);
    }
    const prev = last.current;
    last.current = next;
    if (!enabled || motionReduced()) return;
    for (const [list, ids] of next) {
      const was = prev.get(list);
      if (!was || was.length !== ids.length || was.join("\n") === ids.join("\n") || ids.some((id) => !was.includes(id))) continue;
      const boxes = ids.map((id) => list.querySelector<HTMLElement>(`[data-sidebar-bot-row="${CSS.escape(id)}"]`)?.parentElement ?? null);
      if (boxes.some((box) => !box || typeof box.animate !== "function")) continue;
      const tops = boxes.map((box) => box!.offsetTop);
      ids.forEach((id, index) => {
        const from = was.indexOf(id);
        if (from === index) return;
        const dy = tops[from]! - tops[index]!;
        boxes[index]!.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 300, easing: EASE_OUT });
      });
    }
  });
}

function morphKeys(root: ParentNode): Map<string, HTMLElement> {
  const found = new Map<string, HTMLElement>();
  const twice = new Set<string>();
  for (const node of root.querySelectorAll<HTMLElement>("[data-morph]")) {
    if (node.closest("[data-morph-layer]")) continue;
    const key = node.dataset.morph!;
    if (found.has(key)) twice.add(key);
    found.set(key, node);
  }
  for (const key of twice) found.delete(key);
  return found;
}

interface Arriving {
  fadeInWhole: HTMLElement[];
  fadeInFillOnly: HTMLElement[];
}

function arrivingIn(node: Element, found: Arriving = { fadeInWhole: [], fadeInFillOnly: [] }): Arriving {
  for (const child of node.children) {
    if (!(child instanceof HTMLElement) || child.hasAttribute("data-morph") || child.hasAttribute("data-morph-layer")) continue;
    if (!child.querySelector("[data-morph]")) { found.fadeInWhole.push(child); continue; }
    if (child.getAttribute("aria-current") === "page") found.fadeInFillOnly.push(child);
    arrivingIn(child, found);
  }
  return found;
}

const fillAt = (el: HTMLElement, share: number) => `color-mix(in srgb, ${getComputedStyle(el).backgroundColor} ${share * 100}%, transparent)`;

const withDescendants = (node: Element) => [node, ...node.querySelectorAll("*")];

function scrolledIn(node: Element): Array<{ index: number; top: number }> {
  return withDescendants(node).flatMap((one, index) => (one.scrollTop ? [{ index, top: one.scrollTop }] : []));
}

const MARK_DRAWING = "[data-tako-mark] > svg";
const LIST = "[data-scroll-fade-frame]";
const LIST_FLYERS = "[data-morph-list-flyers]";

interface BarHeights { top: number; bottom: number }

const barsAround = (list: DOMRect, sidebar: DOMRect): BarHeights => ({ top: list.top - sidebar.top, bottom: sidebar.bottom - list.bottom });
const clipOutBars = ({ top, bottom }: BarHeights) => `inset(${top}px 0 ${bottom}px 0)`;

function barsClippedNow(listFlyers: Element): BarHeights | null {
  const [, top, bottom] = /^inset\(([\d.]+)px \S+ ([\d.]+)px\)$/.exec(getComputedStyle(listFlyers).clipPath) ?? [];
  return top && bottom ? { top: Number(top), bottom: Number(bottom) } : null;
}

function mirrorMarks(mirror: MutationObserver, twins: Map<Node, Element>, from: Element, to: Element) {
  const copies = to.querySelectorAll(MARK_DRAWING);
  from.querySelectorAll(MARK_DRAWING).forEach((drawing, index) => {
    const copy = copies[index];
    if (!copy) return;
    twins.set(drawing, copy);
    mirror.observe(drawing, { childList: true });
  });
}

let fading: { leaving: HTMLElement | null; arriving: Arriving } | null = null;

function frameNow(frame: HTMLElement, arriving: Arriving | undefined): HTMLElement {
  const held = [
    ...(arriving?.fadeInWhole ?? []).map((node) => ({ node, name: "opacity" as const, now: getComputedStyle(node).opacity })),
    ...(arriving?.fadeInFillOnly ?? []).map((node) => ({ node, name: "backgroundColor" as const, now: getComputedStyle(node).backgroundColor })),
  ].map((one) => ({ ...one, own: one.node.style[one.name] }));
  for (const { node, name, now } of held) node.style[name] = now;
  const copy = copyOf(frame);
  for (const { node, name, own } of held) node.style[name] = own;
  copy.style.flex = "1 1 0%";
  return copy;
}

function sidebarPart(el: HTMLElement): GlidePart {
  const frameOf = () => el.querySelector<HTMLElement>(":scope > [data-glass-frame]");
  const edge = () => document.querySelector("main")?.getBoundingClientRect().left ?? el.getBoundingClientRect().right;
  const frame = frameOf();
  const box = el.getBoundingClientRect();
  const edgeBefore = edge();
  const listBox = () => el.querySelector(LIST)?.getBoundingClientRect();
  const listBefore = listBox();
  const listFlyersBefore = el.querySelector(LIST_FLYERS);
  const barsBefore = (listFlyersBefore && barsClippedNow(listFlyersBefore)) ?? (listBefore && barsAround(listBefore, box));
  const before = new Map<string, { box: DOMRect; inList: boolean }>();
  for (const [key, node] of morphKeys(el)) before.set(key, { box: node.getBoundingClientRect(), inList: Boolean(node.closest(LIST)) });
  for (const flyer of el.querySelectorAll<HTMLElement>("[data-morph-fly]")) before.set(flyer.dataset.morphFly!, { box: flyer.getBoundingClientRect(), inList: Boolean(flyer.closest(LIST_FLYERS)) });
  const interrupted = fading;
  const arrivingNow = interrupted?.arriving.fadeInWhole.find((node) => node.isConnected);
  const arrived = arrivingNow ? opacityOf(arrivingNow) : 1;
  const left = interrupted?.leaving?.isConnected ? opacityOf(interrupted.leaving) : 0;
  const shown = frame && frameNow(frame, interrupted?.arriving);
  const scrolled = frame ? scrolledIn(frame) : [];

  return {
    beforeCommit(glide) {
      el.style.transition = "none";
      glide.onEnd(() => { el.style.transition = ""; });
    },
    afterCommit(glide) {
      const after = el.getBoundingClientRect();
      const turned = Math.abs(after.width - box.width) > 0.5;
      if (!turned && !interrupted) return;
      const delta = edgeBefore - edge();
      const frameAfter = frameOf();
      const arriving = frameAfter ? arrivingIn(frameAfter) : { fadeInWhole: [], fadeInFillOnly: [] };
      const moved = morphKeys(el);

      const leaving = turned && shown && frame
        ? morphLayer({ zIndex: "30", left: "0", height: `${box.height}px`, width: `${box.width}px`, display: "flex", flexDirection: "column" })
        : interrupted?.leaving ?? null;
      if (leaving) {
        if (turned && shown) leaving.append(shown);
        glide.layer(el, leaving);
        if (turned && shown) {
          const copies = withDescendants(shown);
          for (const { index, top } of scrolled) copies[index]!.scrollTop = top;
        }
        glide.play(leaving, [{ opacity: turned ? 1 : left }, { opacity: 0 }], { duration: LEFTOVER_FADE_MS, easing: EASE_OUT, fill: "forwards" });
        const hidden = box.left + parseFloat(leaving.style.width) - edgeBefore;
        glide.play(leaving, [{ clipPath: `inset(0 ${hidden}px 0 0)` }, { clipPath: `inset(0 ${hidden + Math.max(0, delta)}px 0 0)` }], { fill: "forwards" });
      }
      if (delta < 0) glide.play(el, [{ clipPath: `inset(0 ${-delta}px 0 0)` }, { clipPath: "inset(0 0 0 0)" }]);
      if (delta > 0) {
        const fill = morphLayer({ zIndex: "29", bottom: "0", left: "100%", width: `${delta}px`, background: getComputedStyle(el).backgroundColor, transformOrigin: "0 0" });
        glide.layer(el, fill);
        glide.play(fill, [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { fill: "forwards" });
      }

      const unclippedAvatarLayer = morphLayer({ zIndex: "31", left: "0", width: "0", height: "0", overflow: "visible" });
      glide.layer(el, unclippedAvatarLayer);
      const listAfter = listBox();
      const listFlyers = barsBefore && listAfter ? morphLayer({ zIndex: "31", left: "0", width: `${Math.max(box.width, after.width)}px`, height: `${after.height}px` }) : null;
      if (listFlyers && barsBefore && listAfter) {
        const bars = barsAround(listAfter, after);
        listFlyers.setAttribute("data-morph-list-flyers", "");
        glide.layer(el, listFlyers);
        glide.play(listFlyers, [{ clipPath: clipOutBars({ top: barsBefore.top, bottom: Math.max(barsBefore.bottom, bars.bottom) }) }, { clipPath: clipOutBars(bars) }], { fill: "forwards" });
        const uncovered = { top: Math.max(0, barsBefore.top - bars.top), bottom: Math.max(0, barsBefore.bottom - bars.bottom) };
        const list = el.querySelector(LIST);
        if (list && (uncovered.top || uncovered.bottom)) glide.play(list, [{ clipPath: clipOutBars(uncovered) }, { clipPath: clipOutBars({ top: 0, bottom: 0 }) }]);
      }
      const stillShown = new Set<string>();
      const twins = new Map<Node, Element>();
      const mirror = new MutationObserver((changes) => {
        for (const { target } of changes) {
          const copy = twins.get(target);
          if (copy) copy.innerHTML = (target as Element).innerHTML;
        }
      });
      glide.onEnd(() => mirror.disconnect());
      for (const [key, node] of moved) {
        const was = before.get(key);
        const from = was?.box;
        const to = node.getBoundingClientRect();
        if (!from || !to.width || !from.width) continue;
        const dx = from.left - to.left, dy = from.top - to.top, scale = from.width / to.width;
        if (Math.abs(dy) > after.height) continue;
        const inListNow = Boolean(node.closest(LIST));
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(scale - 1) < 0.01) {
          if (!inListNow || !listAfter || (to.bottom > listAfter.top && to.top < listAfter.bottom)) stillShown.add(key);
          continue;
        }
        stillShown.add(key);
        const flyer = copyOf(node);
        flyer.removeAttribute("data-morph");
        flyer.dataset.morphFly = key;
        Object.assign(flyer.style, { position: "absolute", margin: "0", left: `${to.left - after.left}px`, top: `${to.top - after.top}px`, width: `${to.width}px`, height: `${to.height}px` });
        (listFlyers && was?.inList && inListNow ? listFlyers : unclippedAvatarLayer).append(flyer);
        mirrorMarks(mirror, twins, node, flyer);
        node.style.visibility = "hidden";
        glide.onEnd(() => { node.style.visibility = ""; });
        glide.play(flyer, [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transformOrigin: "0 0", transform: "none" }]);
      }

      if (leaving) for (const node of leaving.querySelectorAll<HTMLElement>("[data-morph]")) if (stillShown.has(node.dataset.morph!)) node.style.visibility = "hidden";

      const from = turned ? left : arrived;
      const comeIn = { duration: GLIDE_MS * 0.7, delay: GLIDE_MS * 0.15, easing: EASE_OUT, fill: "backwards" } as const;
      for (const node of arriving.fadeInWhole) glide.play(node, [{ opacity: from && from * opacityOf(node), offset: 0 }], comeIn);
      for (const node of arriving.fadeInFillOnly) glide.play(node, [{ backgroundColor: fillAt(node, from) }, { backgroundColor: fillAt(node, 1) }], comeIn);
      const now = { leaving, arriving };
      fading = now;
      glide.onEnd(() => { if (fading === now) fading = null; });
    },
  };
}

export function useRailMorph(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => joinColumnGlide(() => root.current && sidebarPart(root.current)), [root]);
  return useCallback((commit: () => void) => glideColumns(commit, { turnsSidebar: true }), []);
}
