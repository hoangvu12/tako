import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";

interface Card {
  element: Element | null;
  isWanted: boolean;
}

export type Turn = "waits" | "draws" | "leaves";

const cards = new Set<Card>();
const listeners = new Set<() => void>();
let drawing: Card | null = null;

const isAfter = (a: Card, b: Card) => (a.element!.compareDocumentPosition(b.element!) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
const newest = (): Card | null => [...cards].filter((card) => card.isWanted).reduce<Card | null>((last, card) => (last && isAfter(last, card) ? last : card), null);

function settle(): void {
  drawing ??= newest();
  for (const listener of listeners) listener();
}

function giveBack(card: Card): void {
  if (drawing === card) drawing = null;
  settle();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function turnOf(card: Card): Turn {
  if (drawing !== card) return "waits";
  const next = newest();
  return next && next !== card ? "leaves" : "draws";
}

export function useLiveTurn(ref: RefObject<Element | null>, isWanted: boolean): { turn: Turn; giveBack(): void } {
  const [card] = useState<Card>(() => ({ element: null, isWanted: false }));
  useEffect(() => {
    card.element = ref.current;
    cards.add(card);
    return () => {
      cards.delete(card);
      giveBack(card);
    };
  }, [card, ref]);
  useEffect(() => {
    card.isWanted = isWanted;
    settle();
  }, [card, isWanted]);
  return { turn: useSyncExternalStore(subscribe, () => turnOf(card)), giveBack: useCallback(() => giveBack(card), [card]) };
}

let drawsFast: boolean | undefined;

export function hasGraphics(): boolean {
  drawsFast ??= (() => {
    if (typeof OffscreenCanvas === "undefined") return false;
    const graphics = new OffscreenCanvas(1, 1).getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    graphics?.getExtension("WEBGL_lose_context")?.loseContext();
    return graphics !== null;
  })();
  return drawsFast;
}
