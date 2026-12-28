export function oneAtATime() {
  const last = new Map<string, Promise<unknown>>();
  return function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const mine = (last.get(key) ?? Promise.resolve()).then(work, work);
    last.set(key, mine);
    const forget = () => { if (last.get(key) === mine) last.delete(key); };
    mine.then(forget, forget);
    return mine;
  };
}
