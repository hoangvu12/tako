import { NOTIFY_GRACE_MS, type Notification, type NotificationLogEntry } from "../../../../packages/shared/notification";
import { finishedNotificationsEnabled } from "./notification-preferences";
import { play } from "./ui-sounds";

export type NotifyFrame = Notification & { id?: string };

export type NotificationTarget = Pick<NotifyFrame, "botId" | "threadId">;

const ASKS = new Set<NotifyFrame["kind"]>(["approval", "question", "sign-in", "secret"]);

export function readOnArrival(frame: Pick<NotifyFrame, "kind">, inView: boolean): boolean {
  return frame.kind !== "spend" && inView;
}

export function hasUnreadNotification(feed: readonly Pick<NotificationLogEntry, "threadId" | "read">[], threadId: string): boolean {
  return feed.some((entry) => entry.threadId === threadId && !entry.read);
}

/** Call from the click: browsers may reject a permission request made later from an SSE frame. Resolves to the permission now in force. */
export async function requestNotificationPermission(): Promise<NotificationPermission | null> {
  if (typeof Notification === "undefined") return null;
  try {
    return Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  } catch {
    return Notification.permission;
  }
}

export interface NotificationBotIdentity {
  id: string;
  avatarUrl?: string | null;
}

function buildNotificationOptions(bot: NotificationBotIdentity): NotificationOptions {
  return { tag: `tako:${bot.id}`, icon: bot.avatarUrl ?? undefined };
}

export function bannerTiming(frame: Pick<NotifyFrame, "kind">, phone: unknown): "skip" | "hold" | "now" {
  if (phone === "viewing") return frame.kind === "spend" ? "hold" : "skip";
  return phone === "open" ? "hold" : "now";
}

export interface BannerContext {
  phone?: unknown;
  stillUnread?: () => boolean;
  inView?: () => boolean;
  onShown?: () => void;
}

const PAGE_BANNERS_KEPT = 50;
const pageBanners = new Map<string, globalThis.Notification>();

export function withdrawNotifications(ids: readonly string[]): void {
  if (!ids.length) return;
  for (const id of ids) {
    const banner = pageBanners.get(id);
    if (!banner) continue;
    pageBanners.delete(id);
    banner.close();
  }
  if (typeof window !== "undefined") window.takoDesktop?.desktopNotifications?.withdraw?.([...ids]);
}

function keepPageBanner(id: string | undefined, banner: globalThis.Notification) {
  if (!id) return;
  pageBanners.delete(id);
  pageBanners.set(id, banner);
  if (pageBanners.size > PAGE_BANNERS_KEPT) pageBanners.delete(pageBanners.keys().next().value!);
}

export function showNotification(
  frame: NotifyFrame,
  onOpen: (target: NotificationTarget) => void,
  avatarUrl?: string | null,
  context: BannerContext = {},
) {
  if (typeof Notification === "undefined") return;
  if (frame.kind === "done" && !finishedNotificationsEnabled()) return;
  const timing = bannerTiming(frame, context.phone);
  if (timing === "skip") return;
  if (timing === "now") return presentNotification(frame, onOpen, avatarUrl, context);
  setTimeout(() => {
    if (context.stillUnread?.() === false) return;
    presentNotification(frame, onOpen, avatarUrl, context);
  }, NOTIFY_GRACE_MS);
}

function presentNotification(
  frame: NotifyFrame,
  onOpen: (target: NotificationTarget) => void,
  avatarUrl: string | null | undefined,
  { inView, onShown }: BannerContext,
) {
  const spend = frame.kind === "spend";
  if (!spend && inView?.()) return;
  if (Notification.permission !== "granted") return;

  const options: NotificationOptions = {
    body: frame.body,
    ...buildNotificationOptions({ id: frame.botId, avatarUrl }),
    ...(spend ? { tag: "tako:spend", icon: undefined } : {}),
    silent: true,
  };
  const shownByPage = () => {
    play();
    const banner = new Notification(frame.title, options);
    banner.onclick = () => {
      window.focus();
      onOpen({ botId: frame.botId, threadId: frame.threadId });
    };
    keepPageBanner(frame.id, banner);
    onShown?.();
  };
  const desktop = window.takoDesktop?.desktopNotifications;
  if (!desktop) return shownByPage();
  void desktop.show({
    title: frame.title, body: frame.body, tag: options.tag, silent: options.silent === true, picture: options.icon, botId: frame.botId, threadId: frame.threadId,
    ...(ASKS.has(frame.kind) ? { ask: true } : {}),
    ...(frame.id ? { id: frame.id } : {}),
  }).then((shown) => {
    if (shown === "withdrawn") return;
    if (!shown) return shownByPage();
    play();
    onShown?.();
  }, shownByPage);
}
