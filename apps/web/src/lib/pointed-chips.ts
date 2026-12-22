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
export type PointedChip = PointedAt & { id: string };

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

const partOf = (at: PointedAt) => (isDesignPick(at) ? `${at.designId} ${at.node}` : `${at.appId} ${at.selector}`);

/** The same part picked twice stays one chip; past the limit the oldest goes. */
export function addPointedChip(threadId: string, chip: PointedAt, replaces: (chip: PointedChip) => boolean = () => false): void {
  const kept = pointedChips(threadId).filter((each) => partOf(each) !== partOf(chip) && !replaces(each));
  set({ ...chips, [threadId]: [...kept, { ...chip, id: randomUuid() }].slice(-POINT_LIMITS.perMessage) });
}

export function removePointedChips(threadId: string, gone: (chip: PointedChip) => boolean): void {
  const list = pointedChips(threadId);
  if (list.some(gone)) set({ ...chips, [threadId]: list.filter((chip) => !gone(chip)) });
}

function asSent({ id: _id, ...at }: PointedChip): Pointed {
  if (isDesignPick(at)) return at;
  const { title: _title, ...element } = at;
  return element;
}

/** The chips a send carries, taken out of the composer; `restore` puts them back when the send fails. */
export function takePointedChips(threadId: string): { pointed: Pointed[]; restore(): void } | null {
  const list = chips[threadId];
  if (!list?.length) return null;
  const { [threadId]: _taken, ...rest } = chips;
  set(rest);
  return {
    pointed: list.map(asSent),
    restore: () => set({ ...chips, [threadId]: [...list, ...pointedChips(threadId)].slice(-POINT_LIMITS.perMessage) }),
  };
}

export function forgetPointedChips(): void {
  set({});
}
