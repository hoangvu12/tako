import { useEffect, useRef, useSyncExternalStore } from "react";
import type { useStore } from "@/state/store";
import { backLayerCount, closeTopLayer, subscribeBackLayers } from "./back-layers";
import type { MobilePlatform } from "./platform";

export function usePhoneBack({ platform, chatId, dmOpen, dispatch, onLeaveChat }: {
  platform: MobilePlatform;
  chatId: string | null;
  dmOpen: boolean;
  dispatch: ReturnType<typeof useStore>["dispatch"];
  onLeaveChat: () => void;
}) {
  const shown = useRef({ chatId, dmOpen });
  shown.current = { chatId, dmOpen };
  const back = useRef(() => {
    if (closeTopLayer()) return true;
    if (shown.current.dmOpen) { dispatch({ type: "closeDm" }); return true; }
    if (shown.current.chatId) { onLeaveChat(); return true; }
    return false;
  });
  useEffect(() => platform.onBack?.(back.current), [platform]);
  const backLayers = useSyncExternalStore(subscribeBackLayers, backLayerCount, () => 0);
  useEffect(() => platform.backAtRoot?.(back.current, !chatId && !dmOpen && backLayers === 0), [platform, chatId, dmOpen, backLayers]);
  const backSlidesPage = (Boolean(chatId) || dmOpen) && backLayers === 0;
  useEffect(() => {
    const listener = back.current;
    platform.backGesture?.(listener, backSlidesPage);
    return () => platform.backGesture?.(listener, false);
  }, [platform, backSlidesPage]);
}
