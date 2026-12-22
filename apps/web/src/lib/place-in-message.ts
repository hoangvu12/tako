export function placeInMessage(pictures: readonly { messageId?: string }[], index: number): { index: number; count: number } {
  const siblings = pictures.flatMap((picture, at) => (picture.messageId === pictures[index]?.messageId ? [at] : []));
  return { index: siblings.indexOf(index) + 1, count: siblings.length };
}
