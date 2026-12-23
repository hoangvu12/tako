import type { SavedScreen } from "./saving.ts";

const MOST_NAMED = 3;
const list = (words: readonly string[]) => [words.slice(0, -1).join(", "), words.at(-1)!].filter(Boolean).join(" and ");

export function picturesNote(screens: readonly SavedScreen[]): string | undefined {
  const files = screens.filter(({ asPictures }) => asPictures?.length);
  if (!files.length) return undefined;
  const what = list([...new Set(files.flatMap(({ asPictures }) => asPictures!))]);
  const where = files.length > MOST_NAMED ? `${files.length} of the files` : list(files.map(({ name }) => name));
  return `${what[0]!.toUpperCase()}${what.slice(1)} are pictures inside ${where}, not shapes.`;
}
