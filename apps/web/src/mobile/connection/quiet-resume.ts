import { useEffect, useState } from "react";
import type { MobilePlatform } from "../platform";

export const QUIET_RESUME_MS = 5_000;

export function watchQuietResume(platform: Pick<MobilePlatform, "onResume">, quiet: (on: boolean) => void,
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> = document): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resumed = () => {
    clearTimeout(timer);
    quiet(true);
    timer = setTimeout(() => quiet(false), QUIET_RESUME_MS);
  };
  const visibility = () => { if (doc.visibilityState === "visible") resumed(); };
  const stop = platform.onResume?.(resumed);
  doc.addEventListener("visibilitychange", visibility);
  return () => {
    clearTimeout(timer);
    stop?.();
    doc.removeEventListener("visibilitychange", visibility);
  };
}

export function useQuietResume(platform: Pick<MobilePlatform, "onResume">): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => watchQuietResume(platform, setQuiet), [platform]);
  return quiet;
}
