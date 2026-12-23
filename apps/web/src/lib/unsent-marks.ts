import { useSyncExternalStore } from "react";
import { EMPTY_DRAWING, isKept, type Drawing } from "./picture-marks";

interface NotSent { draftId: string; name: string; waitingAttachmentId?: string }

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

export function forgetMarkedPicture(key: string): void {
  publish(new Map([...pictures].filter(([other]) => other !== key)));
}

export function useMarkedPicture(key: string): MarkedPicture {
  const snapshot = () => markedPicture(key);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useMarksNotSent(draftId: string): Array<NotSent & { key: string }> {
  const snapshot = () => pictures;
  return [...useSyncExternalStore(subscribe, snapshot, snapshot)].flatMap(([key, { drawing, notSent }]) =>
    notSent?.draftId === draftId && drawing.marks.some(isKept) ? [{ ...notSent, key }] : []);
}
