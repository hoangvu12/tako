export interface Holder { holds(): boolean; leavingWasTried(leaveAnyway: () => void): void }

const holders = new Set<Holder>();

export function holdLeaving(holder: Holder): () => void {
  holders.add(holder);
  return () => { holders.delete(holder); };
}

const whoHolds = (): Holder | undefined => [...holders].find((holder) => holder.holds());

export const leavingIsHeld = (): boolean => whoHolds() !== undefined;

export function whenMayLeave(leave: () => void): void {
  const holder = whoHolds();
  if (holder) holder.leavingWasTried(() => whenMayLeave(leave));
  else leave();
}
