type TakeKey = (event: KeyboardEvent) => void;

let taking: { field: Element; take: TakeKey } | null = null;

/** Until the returned function is called, `take` alone gets the keys pressed in `field`. */
export function takeKeys(field: Element, take: TakeKey): () => void {
  const mine = taking = { field, take };
  return () => { if (taking === mine) taking = null; };
}

export function watchKeysForElsewhere(): void {
  for (const type of ["keydown", "keyup"] as const) {
    window.addEventListener(type, (event) => {
      if (!taking || event.target !== taking.field) return;
      event.stopImmediatePropagation();
      taking.take(event);
    }, true);
  }
}
