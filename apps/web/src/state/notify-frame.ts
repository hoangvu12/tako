import type { NotificationLogEntry, NotifyPhoneState } from "../../../../packages/shared/notification";
import { ownPhone, reportShown } from "@/lib/desktop-presence";
import { readOnArrival, showNotification, withdrawNotifications } from "@/lib/notify";
import type { Action, AppState } from "./store";
import { prefetchChat } from "./push-prefetch";
import { threadInView } from "./thread-in-view";
import { openThread } from "./thread-navigation";

/** `dispatch`: the wrapped one, the only one that PATCHes unread:false back to the server. */
export function receiveNotification(
  notification: NotificationLogEntry,
  phones: Readonly<Record<string, NotifyPhoneState>> | undefined,
  state: () => AppState,
  dispatch: (action: Action) => void,
  rawDispatch: (action: Action) => void,
): void {
  const { id } = notification;
  const inView = () => threadInView(state(), notification.threadId);
  showNotification(notification, (target) => openThread(dispatch, target, state()), state().bots.find((bot) => bot.id === notification.botId)?.avatarUrl, {
    phone: ownPhone(phones),
    stillUnread: () => !state().notifications.some((entry) => entry.id === id && entry.read),
    inView,
    onShown: () => reportShown(id),
  });
  if (document.hasFocus()) reportShown(id);
  const seen = readOnArrival(notification, inView());
  rawDispatch({ type: "notificationReceived", entry: seen ? { ...notification, read: true } : notification });
  if (!seen) return prefetchChat(notification.threadId);
  withdrawNotifications([id]);
  fetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST" }).catch(() => {});
}
