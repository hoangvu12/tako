import { useLayoutEffect, useRef } from "react";
import { setChatCovered } from "@/lib/chat-in-front";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { sideExpanded, type RightSide } from "@/state/right-side";
import { useStore } from "@/state/store";

export function useSideCover({ side, chatId, open }: { side: RightSide; chatId: string; open: boolean }): boolean {
  const { state, dispatch } = useStore();
  const phoneWidth = useMediaQuery(PHONE_LAYOUT);
  const covers = open && (phoneWidth || sideExpanded(side, chatId));
  useLayoutEffect(() => {
    setChatCovered(covers);
    return () => setChatCovered(false);
  }, [covers]);
  const revealed = state.revealThread?.nonce;
  const seen = useRef(revealed);
  useLayoutEffect(() => {
    if (seen.current === revealed) return;
    seen.current = revealed;
    if (open && phoneWidth) dispatch({ type: "closeSide" });
  }, [revealed, open, phoneWidth, dispatch]);
  return covers;
}
