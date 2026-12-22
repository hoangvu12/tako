interface Picture {
  src: string;
  name: string;
  messageId?: string;
}

export function followPicture(before: readonly Picture[], index: number, after: readonly Picture[]): number {
  const kept = Math.max(0, Math.min(index, after.length - 1));
  const shown = before[index];
  if (!shown) return kept;
  const sameMessage = after.flatMap((picture, at) => (picture.messageId === shown.messageId ? [{ picture, at }] : []));
  const named = sameMessage.filter(({ picture }) => picture.name === shown.name);
  if (named.length === 1) return named[0]!.at;
  const bySource = sameMessage.find(({ picture }) => picture.src === shown.src)?.at ?? after.findIndex((picture) => picture.src === shown.src);
  return bySource >= 0 ? bySource : kept;
}

export function placeInMessage(pictures: readonly Picture[], index: number): { index: number; count: number } {
  const siblings = pictures.flatMap((picture, at) => (picture.messageId === pictures[index]?.messageId ? [at] : []));
  return { index: siblings.indexOf(index) + 1, count: siblings.length };
}
