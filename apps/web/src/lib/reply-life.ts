function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  // fnv's low bits barely move with the last characters: mix them through before taking a parity or a remainder
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

/** A span inside `range`, the same for the same seed and salt. */
export function lifeDraw(seed: string, salt: string, range: { min: number; max: number }): number {
  return range.min + (hash(`${seed}|life|${salt}`) % (range.max - range.min + 1));
}
