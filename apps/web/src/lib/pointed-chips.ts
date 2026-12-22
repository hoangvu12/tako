// The parts of a bot's page or Design the person pointed at, waiting in the composer for their next message.
import { useSyncExternalStore } from "react";
import { POINT_LIMITS, type PointedElement } from "../../../../packages/shared/app-frame/point";
import { isDesignPick, type DesignPick, type Pointed } from "../../../../packages/shared/design/pick";
import { randomUuid } from "./random-uuid";

interface PagePart extends PointedElement {
  /** The page's title when it was picked. */
  title: string;
}

type PointedAt = PagePart | DesignPick;
export type PointedChip = PointedAt & { id: string; number: number };

let chips: Readonly<Record<string, readonly PointedChip[]>> = {};
const listeners = new Set<() => void>();

function set(next: Readonly<Record<string, readonly PointedChip[]>>) {
  chips = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const EMPTY: readonly PointedChip[] = [];

export const pointedChips = (threadId: string): readonly PointedChip[] => chips[threadId] ?? EMPTY;

export function usePointedChips(threadId: string): readonly PointedChip[] {
  return useSyncExternalStore(subscribe, () => pointedChips(threadId), () => EMPTY);
}

const highestIn = (list: readonly PointedChip[]) => Math.max(0, ...list.map(({ number }) => number));
const partOf = (at: PointedAt) => (isDesignPick(at) ? `${at.designId} ${at.node}` : `${at.appId} ${at.selector}`);

/** The same part picked twice stays one chip with its number; past the limit the oldest goes. */
export function addPointedChip(threadId: string, at: PointedAt, replaces: (chip: PointedChip) => boolean = () => false): void {
  const list = pointedChips(threadId), same = list.find((each) => partOf(each) === partOf(at));
  const kept = list.filter((each) => each === same || !replaces(each));
  const chip = { ...at, id: randomUuid(), number: same?.number ?? highestIn(kept) + 1 };
  set({ ...chips, [threadId]: same ? kept.map((each) => (each === same ? chip : each)) : [...kept, chip].slice(-POINT_LIMITS.perMessage) });
}

export function removePointedChips(threadId: string, gone: (chip: PointedChip) => boolean): void {
  const list = pointedChips(threadId);
  if (list.some(gone)) set({ ...chips, [threadId]: list.filter((chip) => !gone(chip)) });
}

function asSent({ id: _id, ...at }: PointedChip, index: number): Pointed {
  const number = at.number === index + 1 ? undefined : at.number;
  if (isDesignPick(at)) return { ...at, number };
  const { title: _title, ...element } = at;
  return { ...element, number };
}

/** The chips a send carries, taken out of the composer; `restore` puts them back when the send fails. */
export function takePointedChips(threadId: string): { pointed: Pointed[]; restore(): void } | null {
  const list = chips[threadId];
  if (!list?.length) return null;
  const { [threadId]: _taken, ...rest } = chips;
  set(rest);
  return {
    pointed: list.map(asSent),
    restore: () => {
      const newer = pointedChips(threadId).map((chip) => ({ ...chip, number: chip.number + highestIn(list) }));
      set({ ...chips, [threadId]: [...list, ...newer].slice(-POINT_LIMITS.perMessage) });
    },
  };
}

export function forgetPointedChips(): void {
  set({});
}
