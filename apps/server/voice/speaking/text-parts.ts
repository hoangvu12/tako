const BREAKS = [/[.!?…](?=\s)|[。！？]/gu, /[,;:](?=\s)|[，；：、]/gu, /\s/gu];
const LETTERS = new Intl.Segmenter();

function breakIn(text: string): number {
  for (const kind of BREAKS) {
    const last = [...text.matchAll(kind)].at(-1);
    if (last) return last.index + last[0].length;
  }
  return [...LETTERS.segment(text)].at(-1)!.index || text.length;
}

export function partsOf(text: string, most: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > most) {
    const end = breakIn(rest.slice(0, most));
    parts.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  return [...parts, rest];
}
