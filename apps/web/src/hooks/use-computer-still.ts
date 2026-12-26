import { useEffect, useRef, useState } from "react";

import { shownPagePicture } from "@/lib/local-browser";
import { api, type Bot } from "@/state/store";

export const STILL_EVERY_MS = 5_000;
const ASK_AGAIN_MS = 1_000;
const QUICK_ASKS = 3;

/** The picture on the computer card: one at most every five seconds, and only after a step (`change`) or while one that
 * works on by itself is running. While there is none yet, it asks sooner for the first few times. */
export function useComputerStill({ id, threadId }: Pick<Bot, "id" | "threadId">, { wanted, change, running, pageIsShown }: { wanted: boolean; change: string; running: boolean; pageIsShown: boolean }): string | null {
  const [still, setStill] = useState<string | null>(null);
  const [missedLate, setMissedLate] = useState(0);
  const last = useRef<{ at: number; change?: string; missed?: boolean }>({ at: -Infinity });
  useEffect(() => {
    if (!wanted) return;
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    let misses = 0;
    const next = () => {
      const { at, missed, change: asked } = last.current;
      if (asked === change && !missed && !running) return;
      const every = missed && misses < QUICK_ASKS ? ASK_AGAIN_MS : STILL_EVERY_MS;
      timer = setTimeout(take, Math.max(0, at + every - Date.now()));
    };
    const take = async () => {
      const mine = { at: Date.now(), change };
      last.current = mine;
      const onRightSide = pageIsShown ? shownPagePicture() : null;
      const { picture } = onRightSide ? { picture: onRightSide } : await api(`/api/bots/${encodeURIComponent(id)}/computer-use/picture?threadId=${encodeURIComponent(threadId)}`, { method: "POST", background: true })
        .catch(() => ({ picture: null })) as { picture: string | null };
      if (picture) {
        setStill(picture);
        misses = 0;
      } else if (last.current === mine) {
        last.current = { at: Date.now(), change, missed: true };
        misses += 1;
        if (over) setMissedLate((count) => count + 1);
      }
      if (!over) next();
    };
    next();
    return () => { over = true; clearTimeout(timer); };
  }, [id, threadId, wanted, change, running, pageIsShown, missedLate]);
  return still;
}
