export interface Holder { holds(): boolean; leavingWasTried(): void }

const holders = new Set<Holder>();

export function holdLeaving(holder: Holder): void {
  holders.add(holder);
}

export function leavingIsHeld(): boolean {
  return [...holders].some((holder) => holder.holds());
}

export function mayLeave(): boolean {
  const holding = [...holders].filter((holder) => holder.holds());
  for (const holder of holding) holder.leavingWasTried();
  return holding.length === 0;
}
