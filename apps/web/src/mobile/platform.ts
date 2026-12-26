import type { ShortcutsBridge } from "./shortcuts";
import { createContext, useContext } from "react";
import type { MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import type { NativeAction } from "./phone-actions";
import { copyText } from "@/lib/copy-text";
import { savedHereIfAllowed } from "@/lib/saved";
import type { SavedName } from "@/lib/saved-names";

export type HapticKind = "light" | "soft" | "medium" | "selection" | "error" | "success";

export interface KeyboardFrame {
  /** Height the keyboard covers, in css px, 0 when hidden. */
  height: number;
  /** Starting to move (`will`) or settled (`did`). */
  phase: "will" | "did";
  /** A `will` straight from the system's notification: the keyboard's own duration in seconds and when it started to
   * move, in epoch ms, so the page can start its ride as far in as the bridge hop cost. */
  duration?: number;
  at?: number;
}

export type BackGestureEvent =
  | { phase: "start" | "progress"; progress: number }
  | { phase: "cancel" | "commit" };

/** A push still in Notification Center: its own identifier, the conversation and the notification it was for. */
export interface DeliveredNotification { id: string; threadId?: string; notificationId?: string }

/** A bot's picture for the notifications the system shows while the app is closed: base64 PNG, 128 px square. */
export interface NotificationAvatar { botId: string; png: string }

export type CameraPermission = "granted" | "denied" | "prompt";

export interface CameraSession {
  stop(): Promise<void>;
  torch?: { set(on: boolean): Promise<void> };
}

export interface CameraScanner {
  permission(): Promise<CameraPermission>;
  request(): Promise<CameraPermission>;
  /** The OS settings page for this app, where a refused camera is turned back on. */
  openSettings?(): Promise<void>;
  start(options: { onCode: (text: string) => void; video?: HTMLVideoElement | null }): Promise<CameraSession>;
}

/** Everything the phone layer asks of the device. The native app supplies Capacitor plugins; the web preview and a
 * plain browser get the fallbacks in `webPlatform`. Capability flags, never user-agent guesses. */
export interface MobilePlatform {
  kind: "android" | "web";
  native: boolean;
  haptic(kind: HapticKind): void;
  /** Native keyboard events; absent where the visual viewport is the only signal. */
  onKeyboard?(listener: (frame: KeyboardFrame) => void): () => void;
  hideKeyboard?(): void;
  /** Android: the field that now has focus is the chat composer's (`true`), whose keyboard the page rides in a window
   * of full height, or another, for which the window ends at the keyboard. */
  keyboardMode?(ride: boolean): void;
  setStatusBar?(style: "dark" | "light"): void;
  /** The look the system's own surfaces take over the app (its menus, the keyboard): the app's, or the phone's for "system". */
  setAppearance?(scheme: "system" | "light" | "dark"): void;
  /** Android's back; return true when handled. The newest listener is asked first and an older one only when it
   * declines (`handleBack`); when none takes it the app goes to the background. */
  onBack?(listener: () => boolean): () => void;
  /** A back listener is on its first screen and would decline (default: it is not). While every listener is, back goes
   * to the system, which plays its predictive back-to-home. */
  backAtRoot?(listener: () => boolean, atRoot: boolean): void;
  /** Android 14+: while `on` and this back listener is the newest, the back gesture drives the page itself. */
  backGesture?(listener: () => boolean, on: boolean): void;
  /** The back gesture's start, its progress (0 to 1 of the way the system lets it go), a cancel, and its commit. A
   * listener returns true for a commit it plays itself; a commit nobody takes (a back button) goes to `onBack`. */
  onBackGesture?(listener: (event: BackGestureEvent) => boolean): () => void;
  /** Links the OS hands the app: tako://pair, tako://open, the desktop's thread links. A listener returns
   * true when the link was its kind; the link that launched the app waits for the first listener that takes it. */
  onAppUrl?(listener: (url: string) => boolean): () => void;
  onResume?(listener: () => void): () => void;
  /** The app went to the background. */
  onPause?(listener: () => void): () => void;
  /** The phone moved to another network (Wi-Fi to cellular, another Wi-Fi) or lost or got one back. */
  onNetworkChange?(listener: () => void): () => void;
  /** Non-secret key/value storage. */
  prefs: {
    get: (key: SavedName) => Promise<string | null>;
    set: (key: SavedName, value: string) => Promise<void>;
    remove: (key: SavedName) => Promise<void>;
  };
  /** Keystore. The web fallback keeps secrets in session memory only. */
  secrets: {
    get: (key: SavedName) => Promise<string | null>;
    set: (key: SavedName, value: string) => Promise<void>;
    remove: (key: SavedName) => Promise<void>;
  };
  chrome?: undefined;
  camera?: CameraScanner;
  readClipboard?(): Promise<string | null>;
  writeClipboard?(text: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  /** Closes the in-app browser sheet openExternal showed, if one is up. */
  closeBrowser?(): void;
  share?(data: { title?: string; text?: string; url?: string }): Promise<void>;
  /** A file to the system share sheet (Save to Files, Save Image); absent in a build without the file plugin. */
  shareFile?(file: File): Promise<void>;
  /** Push registration; resolves the device token or null when refused or unsupported. Without `prompt` it never shows
   * the system's question: a phone not yet asked resolves null. */
  registerPush?(options?: { prompt?: boolean }): Promise<{ token: string; platform: "fcm" } | null>;
  /** Whether the system lets this app show notifications: `prompt` until the person has been asked. */
  pushPermission?(): Promise<"granted" | "denied" | "prompt">;
  requestPushPermission?(): Promise<"granted" | "denied" | "prompt">;
  openPushSettings?(): Promise<void>;
  onNotificationOpen?(listener: (target: MobileOpenTarget) => void): () => void;
  /** A push about a chat that reached the app while it runs. */
  onPushReceived?(listener: (target: MobileOpenTarget) => void): () => void;
  /** The conversation on screen, null for none: a push about it shows nothing while the app is open, any other shows
   * the system's own banner. */
  setViewingThread?(threadId: string | null): void;
  /** What Notification Center holds from the bot host, and its removal. */
  deliveredNotifications?(): Promise<DeliveredNotification[]>;
  removeDeliveredNotifications?(ids: readonly string[]): Promise<void>;
  /** The app icon's count: the unread notifications. */
  setBadge?(count: number): void;
  /** The key a push's preview is sealed to, so only this phone reads it; null where the system cannot open one. */
  pushPreviewKey?(): Promise<string | null>;
  /** The app draws its own notifications from data-only pushes (Android), so the workspace may send those. */
  pushDraws?: boolean;
  /** Bots' pictures, kept where the system's notification code reads them while the app is closed. */
  cacheNotificationAvatars?(avatars: readonly NotificationAvatar[]): Promise<void>;
  /** A push's button, its reply field, or a tap on a push from the bot host; one that arrived before a listener
   * waits for the first. */
  onPhoneAction?(listener: (action: NativeAction) => void): () => void;
  /** A notification tap, a push's button or a link that opened the app is waiting for the page to take it: what it opens
   * is shown first, never the chat the app was left on. */
  launchOpens?(): boolean;
  /** Android's app shortcuts: the bots listed when the app's icon is held. */
  shortcuts?: ShortcutsBridge;
  deviceName(): string;
  appVersion: string;
}

const memorySecrets = new Map<string, string>();

export function handleBack(listeners: ReadonlyArray<() => boolean>): boolean {
  for (let at = listeners.length - 1; at >= 0; at -= 1) if (listeners[at]!()) return true;
  return false;
}

const SCAN_EVERY_MS = 150;

export function pageCamera(): CameraScanner | undefined {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return undefined;
  return {
    async permission() {
      try {
        const result = await navigator.permissions?.query({ name: "camera" as PermissionName });
        return result?.state === "granted" || result?.state === "denied" ? result.state : "prompt";
      } catch { return "prompt"; }
    },
    async request() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        for (const track of stream.getTracks()) track.stop();
        return "granted";
      } catch { return "denied"; }
    },
    async start({ onCode, video }) {
      if (!video) throw new Error("video-required");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } });
      const seen = new Set<string>();
      let stopped = false;
      let frame = 0;
      let lastScan = -Infinity;
      const stop = async () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(frame);
        for (const track of stream.getTracks()) track.stop();
        if (video.srcObject === stream) {
          video.pause();
          video.srcObject = null;
        }
      };
      try {
        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.srcObject = stream;
        await video.play();
        const { readQr } = await import("./read-qr");
        const scan = (now: number) => {
          if (stopped) return;
          frame = requestAnimationFrame(scan);
          if (now - lastScan < SCAN_EVERY_MS || video.readyState < 2) return;
          lastScan = now;
          const text = readQr(video);
          if (!text || seen.has(text)) return;
          seen.add(text);
          onCode(text);
        };
        frame = requestAnimationFrame(scan);
        const track = stream.getVideoTracks()[0];
        const capabilities = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        return {
          stop,
          torch: capabilities?.torch ? {
            async set(on) {
              if (!stopped) await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
            },
          } : undefined,
        };
      } catch (error) {
        await stop();
        throw error;
      }
    },
  };
}

export function webPlatform(): MobilePlatform {
  const local = savedHereIfAllowed();
  return {
    kind: "web",
    native: false,
    haptic(kind) {
      // android chrome honours vibrate; ios safari ignores it, which is the honest answer for a browser
      const pattern = kind === "error" ? [12, 40, 12] : kind === "medium" ? 14 : kind === "selection" ? 4 : 8;
      try { navigator.vibrate?.(pattern); } catch {}
    },
    prefs: {
      get: async (key) => local?.getItem(key) ?? null,
      set: async (key, value) => { local?.setItem(key, value); },
      remove: async (key) => { local?.removeItem(key); },
    },
    secrets: {
      get: async (key) => memorySecrets.get(key) ?? null,
      set: async (key, value) => { memorySecrets.set(key, value); },
      remove: async (key) => { memorySecrets.delete(key); },
    },
    camera: pageCamera(),
    async readClipboard() {
      try { return await navigator.clipboard?.readText() ?? null; } catch { return null; }
    },
    async writeClipboard(text) {
      return (await copyText(text)) === "copied";
    },
    openExternal: async (url) => { window.open(url, "_blank", "noopener"); },
    share: typeof navigator !== "undefined" && "share" in navigator
      ? async (data) => { await navigator.share(data).catch(() => {}); }
      : undefined,
    deviceName: () => (/iphone/i.test(navigator.userAgent) ? "iPhone" : /android/i.test(navigator.userAgent) ? "Android phone" : "Phone browser"),
    appVersion: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
  };
}

export const PlatformContext = createContext<MobilePlatform | null>(null);

export function usePlatform(): MobilePlatform {
  const platform = useContext(PlatformContext);
  if (!platform) throw new Error("usePlatform outside the mobile root");
  return platform;
}
