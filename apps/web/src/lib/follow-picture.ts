interface Picture {
  src: string;
  name: string;
}

export function followPicture(before: readonly Picture[], index: number, after: readonly Picture[]): number {
  const kept = Math.max(0, Math.min(index, after.length - 1));
  const shown = before[index];
  if (!shown) return kept;
  const named = after.flatMap((picture, at) => (picture.name === shown.name ? [at] : []));
  if (named.length === 1) return named[0]!;
  const bySource = after.findIndex((picture) => picture.src === shown.src);
  return bySource >= 0 ? bySource : kept;
}
