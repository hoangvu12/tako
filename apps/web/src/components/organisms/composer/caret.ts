export interface Caret {
  at(): number;
  move(to: number): void;
  subscribe(listener: () => void): () => void;
}

export function createCaret(): Caret {
  let place = 0;
  const listeners = new Set<() => void>();
  return {
    at: () => place,
    move: (to) => {
      if (to === place) return;
      place = to;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
