import type { MediaSize } from "../../../../packages/shared/wire.ts";

export type { MediaSize };

const sizesByName = new Map<string, MediaSize>();
const sizesBySrc = new Map<string, MediaSize>();

export const validSize = (size: MediaSize | null | undefined): size is MediaSize =>
  Boolean(size && Number.isFinite(size.w) && Number.isFinite(size.h) && size.w > 0 && size.h > 0);

const nameOf = (pathOrSrc: string) => {
  const last = pathOrSrc.split(/[?#]/, 1)[0]!.split(/[\\/]/).pop() ?? "";
  try { return decodeURIComponent(last); } catch { return last; }
};

export function noteMediaSizes(media: Readonly<Record<string, MediaSize>> | undefined): void {
  if (!media) return;
  for (const [name, size] of Object.entries(media)) if (validSize(size) && !sizesByName.has(name)) sizesByName.set(name, size);
}

export function knownImageSize(pathOrSrc: string, media?: Readonly<Record<string, MediaSize>>): MediaSize | undefined {
  const name = nameOf(pathOrSrc);
  const fromMessage = media?.[name];
  if (validSize(fromMessage)) return fromMessage;
  return sizesByName.get(name) ?? sizesBySrc.get(pathOrSrc);
}

export function rememberImageSize(src: string, size: { width: number; height: number } | null): void {
  if (!size || sizesBySrc.has(src)) return;
  const next = { w: size.width, h: size.height };
  if (validSize(next)) sizesBySrc.set(src, next);
}

export function reservedAspect(size: MediaSize | undefined, fallback = 4 / 3, clamp: [number, number] = [0.6, 2.4]): { ratio: number; known: boolean } {
  if (!validSize(size)) return { ratio: fallback, known: false };
  return { ratio: Math.min(Math.max(size.w / size.h, clamp[0]), clamp[1]), known: true };
}

export function __resetMediaSizesForTests(): void {
  sizesByName.clear();
  sizesBySrc.clear();
}
