/** How far a transform moves its element from its place, in pixels. */
export function movedBy(transform: string): { x: number; y: number } {
  const [, axis = "", lengths = ""] = /translate(X|Y|3d)?\(([^)]*)\)/.exec(transform) ?? [];
  const [first = 0, second = 0] = lengths.split(",").map((length) => Number.parseFloat(length) || 0);
  return axis === "Y" ? { x: 0, y: first } : { x: first, y: second };
}
