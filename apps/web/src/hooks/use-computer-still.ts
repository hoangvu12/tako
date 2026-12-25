import { useEffect, useRef, useState } from "react";

import { shownPagePicture } from "@/lib/local-browser";
import { api, type Bot } from "@/state/store";

export const STILL_EVERY_MS = 5_000;
const ASK_AGAIN_MS = 1_000;

/** The picture on the computer card: one at most every five seconds, and only after a step (`change`) or while one that
 * works on by itself is running. */
export function useComputerStill({ id, threadId }: Pick<Bot, "id" | "threadId">, { wanted, change, running, pageIsShown }: { wanted: boolean; change: string; running: boolean; pageIsShown: boolean }): string | null {
  const [still, setStill] = useState<string | null>(null);
  const last = useRef<{ at: number; change?: string }>({ at: -Infinity });
  useEffect(() => {
    if (!wanted) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const next = () => {
      if (last.current.change === change && !running) return;
      timer = setTimeout(take, Math.max(0, last.current.at + STILL_EVERY_MS - Date.now()));
    };
    const take = async () => {
      last.current = { at: Date.now(), change };
      const onRightSide = pageIsShown ? shownPagePicture() : null;
      const { picture } = onRightSide ? { picture: onRightSide } : await api(`/api/bots/${encodeURIComponent(id)}/computer-use/picture?threadId=${encodeURIComponent(threadId)}`, { method: "POST", background: true })
        .catch(() => ({ picture: null })) as { picture: string | null };
      if (picture) setStill(picture);
      else last.current = { at: Date.now() + ASK_AGAIN_MS - STILL_EVERY_MS };
      if (!over) next();
    };
    next();
    return () => { over = true; clearTimeout(timer); };
  }, [id, threadId, wanted, change, running, pageIsShown]);
  return still;
}
