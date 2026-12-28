import { useLayoutEffect, useState, type RefObject } from "react";
import type { MotionValue } from "motion/react";
import { useHeight } from "../shared";

export const CARD_W = 304;
export const CHAT_SHARE = 0.6;
export const CHAT_MAX_H = 500;
const CHAT_MIN_H = 360;
const CARD_MARGIN = 8;
const FIRST_HEIGHT = 64;

export const chatHeight = (stageH: number) => Math.round(Math.min(stageH - 2 * CARD_MARGIN, CHAT_MAX_H, Math.max(CHAT_MIN_H, stageH * CHAT_SHARE)));

interface CardPlace {
  shownId: string | null;
  list: RefObject<HTMLElement | null>;
  listMovesWith: string;
  top: MotionValue<number>;
  stageH: number;
}

export function useCardPlace({ shownId, list, listMovesWith, top, stageH }: CardPlace) {
  const { height, ref: words } = useHeight(FIRST_HEIGHT);
  const [middle, setMiddle] = useState(stageH / 2);
  useLayoutEffect(() => {
    const rows = list.current;
    const row = shownId && rows?.querySelector<HTMLElement>(`[data-row="${CSS.escape(shownId)}"]`);
    if (rows && row) setMiddle(top.get() + rows.offsetTop + row.offsetTop - rows.scrollTop + row.offsetHeight / 2);
  }, [shownId, list, listMovesWith, top]);
  const y = Math.round(Math.min(stageH - height - CARD_MARGIN, Math.max(CARD_MARGIN, middle - height / 2)));
  return { y, height, words };
}
