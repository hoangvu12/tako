import { useEffect, type RefObject } from "react";
import { openChatLink } from "@/components/organisms/chat/ThreadRefs";
import { parseBotRefUrl, parseThreadRefUrl } from "@/lib/thread-refs";
import { prefetchChat } from "@/state/push-prefetch";
import type { useStore } from "@/state/store";
import { parseMobileOpenLink, type MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import type { useConnections } from "./connection/connections";
import { placeForTarget } from "./open-chat-restore";
import type { MobilePlatform } from "./platform";

type Store = ReturnType<typeof useStore>;

export function useAppLinks({ platform, dispatch, openTarget, latest, saved, place, onChat }: {
  platform: MobilePlatform;
  dispatch: Store["dispatch"];
  openTarget: (target: MobileOpenTarget) => void;
  latest: RefObject<Store["state"]>;
  saved: RefObject<ReturnType<typeof useConnections>>;
  place: Parameters<typeof placeForTarget>[2];
  onChat: (botId: string) => void;
}) {
  useEffect(() => platform.onAppUrl?.((url) => {
    const target = parseMobileOpenLink(url);
    if (target) { openTarget(target); return true; }
    const bot = parseBotRefUrl(url);
    const thread = parseThreadRefUrl(url);
    if (!bot && !thread) return false;
    if (openChatLink(dispatch, url, latest.current, true)) {
      const owner = bot?.botId ?? thread?.botId ?? latest.current.bots.find((b) => b.threadId === thread?.threadId || b.tasks?.some((task) => task.threadId === thread?.threadId))?.id;
      if (owner) onChat(owner);
    }
    return true;
  }), [platform, openTarget, dispatch, latest, onChat]);
  useEffect(() => platform.onNotificationOpen?.(openTarget), [platform, openTarget]);
  useEffect(() => platform.onPushReceived?.((target) => {
    if (target.threadId && !placeForTarget(target.environmentId, saved.current.connections, place)) prefetchChat(target.threadId);
  }), [platform, place, saved]);
}
