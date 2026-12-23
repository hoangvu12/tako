import { useSyncExternalStore } from "react";
import { EMPTY_DRAWING, isKept, type Drawing } from "./picture-marks";

interface NotSent { draftId: string; name: string }

export interface MarkedPicture { drawing: Drawing; sending: boolean; notSent: NotSent | null }

const UNMARKED: MarkedPicture = { drawing: EMPTY_DRAWING, sending: false, notSent: null };
let pictures: ReadonlyMap<string, MarkedPicture> = new Map();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish(next: ReadonlyMap<string, MarkedPicture>): void {
  pictures = next;
  for (const listener of listeners) listener();
}

export const markedPicture = (key: string): MarkedPicture => pictures.get(key) ?? UNMARKED;

export function changeMarkedPicture(key: string, change: Partial<MarkedPicture>): void {
  publish(new Map(pictures).set(key, { ...markedPicture(key), ...change }));
}

export function redrawPicture(key: string, redraw: (drawing: Drawing) => Drawing): void {
  const drawing = redraw(markedPicture(key).drawing);
  changeMarkedPicture(key, drawing.marks.some(isKept) ? { drawing } : { drawing, notSent: null });
}

export function takeMarkedPictures(keys: readonly string[]): () => void {
  const taken = [...pictures].filter(([key]) => keys.includes(key));
  publish(new Map([...pictures].filter(([key]) => !keys.includes(key))));
  return () => publish(new Map([...pictures, ...taken]));
}

export const forgetMarkedPictures = (): void => publish(new Map());

export function useMarkedPicture(key: string): MarkedPicture {
  const snapshot = () => markedPicture(key);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useMarksNotSent(draftId: string): Array<NotSent & { key: string }> {
  const snapshot = () => pictures;
  return [...useSyncExternalStore(subscribe, snapshot, snapshot)].flatMap(([key, { drawing, notSent }]) =>
    notSent?.draftId === draftId && drawing.marks.some(isKept) ? [{ ...notSent, key }] : []);
}
