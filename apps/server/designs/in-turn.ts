export function oneAtATimePerDesign() {
  const last = new Map<string, Promise<unknown>>();
  return function inTurn<T>(designId: string, work: () => Promise<T>): Promise<T> {
    const mine = (last.get(designId) ?? Promise.resolve()).then(work, work);
    last.set(designId, mine);
    const forget = () => { if (last.get(designId) === mine) last.delete(designId); };
    mine.then(forget, forget);
    return mine;
  };
}
