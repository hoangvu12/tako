import { useEffect, useRef, useSyncExternalStore } from "react";
import { backLayerCount, closeTopLayer, subscribeBackLayers } from "./back-layers";
import type { MobilePlatform } from "./platform";

export function usePhoneBack({ platform, chatId, onLeaveChat }: {
  platform: MobilePlatform;
  chatId: string | null;
  onLeaveChat: () => void;
}) {
  const shown = useRef(chatId);
  shown.current = chatId;
  const back = useRef(() => {
    if (closeTopLayer()) return true;
    if (shown.current) { onLeaveChat(); return true; }
    return false;
  });
  useEffect(() => platform.onBack?.(back.current), [platform]);
  const backLayers = useSyncExternalStore(subscribeBackLayers, backLayerCount, () => 0);
  useEffect(() => platform.backAtRoot?.(back.current, !chatId && backLayers === 0), [platform, chatId, backLayers]);
  const backSlidesPage = Boolean(chatId) && backLayers === 0;
  useEffect(() => {
    const listener = back.current;
    platform.backGesture?.(listener, backSlidesPage);
    return () => platform.backGesture?.(listener, false);
  }, [platform, backSlidesPage]);
}
