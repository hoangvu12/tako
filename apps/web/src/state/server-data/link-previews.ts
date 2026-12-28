import { useEffect, useSyncExternalStore } from "react";

import type { LinkPreview } from "../../../../../packages/shared/link-preview";
import type { Read } from "./read";
import { useRead } from "./use-read";

export type LoadedPreview = LinkPreview | null;

interface Answer { preview: LoadedPreview }

const previewOf = (href: string): Read<Answer> => ({
  path: `/api/link-preview?url=${encodeURIComponent(href)}`,
  due: { afterMs: Infinity },
  answer: (body) => ({ preview: (body as Partial<Answer>).preview ?? null }),
  alwaysOfThisServer: true,
});

const picturesTried = new Map<string, boolean>();
const waiting = new Set<() => void>();

function whenOneIsTried(listener: () => void): () => void {
  waiting.add(listener);
  return () => { waiting.delete(listener); };
}

function tryPicture(src: string): void {
  const picture = new Image();
  const note = (draws: boolean) => {
    picturesTried.set(src, draws);
    for (const listener of waiting) listener();
  };
  picture.onload = () => note(true);
  picture.onerror = () => note(false);
  picture.src = src;
}

function usePictureDraws(src: string | undefined): boolean | undefined {
  const now = () => (src === undefined ? false : picturesTried.get(src));
  const draws = useSyncExternalStore(whenOneIsTried, now, now);
  const isUntried = draws === undefined;
  useEffect(() => { if (src !== undefined && isUntried) tryPicture(src); }, [src, isUntried]);
  return draws;
}

export function useLinkPreview(href: string | undefined): LoadedPreview | undefined {
  const { value, failed } = useRead(href === undefined ? null : previewOf(href));
  const preview = value?.preview;
  const pictureDraws = usePictureDraws(preview?.image?.src);
  if (failed && !value) return null;
  if (preview === null) return null;
  const isLoading = preview === undefined || pictureDraws === undefined;
  if (isLoading) return undefined;
  const hasSomethingToShow = preview.title || preview.description || pictureDraws;
  if (!hasSomethingToShow) return null;
  return pictureDraws ? preview : { ...preview, image: null };
}
