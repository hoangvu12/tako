import type { ShortcutsBridge } from "./shortcuts";
import { createContext, useContext } from "react";
import type { MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import type { TurnActivityAttributes, TurnActivityState } from "../../../../packages/shared/phone-activity";
import type { NativeAction } from "./phone-actions";
import { copyText } from "@/lib/copy-text";
import { savedHereIfAllowed } from "@/lib/saved";
import type { SavedName } from "@/lib/saved-names";
import type { GlassBridge } from "./glass/bridge";
import type { MenuBridge } from "./native-menu";
import type { SystemControls } from "@/lib/system-control";
import type { SystemDialogs } from "@/lib/system-dialog";

export type HapticKind = "light" | "soft" | "medium" | "selection" | "error" | "success";

export interface KeyboardFrame {
  /** Css px, 0 when hidden. */
  height: number;
  phase: "will" | "did";
  /** Seconds. */
  duration?: number;
  at?: number;
  /** Css px the native side lifts the whole page by itself. */
  lift?: number;
}

export type BackGestureEvent =
  | { phase: "start" | "progress"; progress: number }
  | { phase: "cancel" | "commit" };

export interface DeliveredNotification { id: string; threadId?: string; notificationId?: string }

/** Base64 PNG, 128 px square. */
export interface NotificationAvatar { botId: string; png: string }

export type CameraPermission = "granted" | "denied" | "prompt";

export interface CameraSession {
  stop(): Promise<void>;
  torch?: { set(on: boolean): Promise<void> };
  fullScreen?: boolean;
  busy?(on: boolean, label?: string): void;
}

export interface ScanOverlay {
  title: string;
  hint: string;
  close: string;
  torch: string;
  /** `icon` is an SF Symbol. */
  actions: { key: string; title: string; icon?: string }[];
}

export interface CameraScanner {
  permission(): Promise<CameraPermission>;
  request(): Promise<CameraPermission>;
  openSettings?(): Promise<void>;
  start(options: {
    onCode: (text: string) => void;
    video?: HTMLVideoElement | null;
    overlay?: ScanOverlay;
    onAction?: (key: string) => void;
  }): Promise<CameraSession>;
}

/** `symbol` is an SF Symbol. */
export interface SystemMenuAction { key: string; label: string; detail?: string; symbol?: string; danger?: boolean; disabled?: boolean; checked?: boolean; separated?: boolean }

/** `symbol` is an SF Symbol; `picture` is a part of the page the device keeps a snapshot of under `key`. */
export interface BarItem {
  id: string;
  label: string;
  symbol?: string;
  title?: string;
  role?: "close" | "cancel" | "done" | "confirm";
  badge?: number;
  disabled?: boolean;
  picture?: { key: string; data?: string; url?: string; x?: number; y?: number; width?: number; height?: number };
}

export interface BarSearchConfig {
  key: string;
  placeholder: string;
  value?: string;
  autoFocus?: boolean;
}

export interface BarConfig { title?: string; status?: string; leading: BarItem[]; trailing: BarItem[]; search?: BarSearchConfig }

/** iOS 26 and later. */
export interface MobileChrome {
  setBar(config: BarConfig | null): void;
  onBarPress(listener: (id: string) => void): () => void;
  onPictureTaken(listener: (key: string) => void): () => void;
  onSearchChange?(listener: (text: string) => void): () => void;
  onSearchCancel?(listener: () => void): () => void;
  freeze(): Promise<void>;
  thaw(): Promise<void>;
  /** Css px; null fills the screen. */
  presentSheet(height: number | null): Promise<void>;
  resizeSheet(height: number): void;
  dismissSheet(): Promise<void>;
  onSheetDismissed(listener: () => void): () => void;
  beginPush?(): Promise<boolean>;
  commitPush?(token: string): Promise<boolean>;
  cancelPush?(): Promise<void>;
  popPage?(token: string, options?: { animated?: boolean }): Promise<boolean>;
  finishPop?(): Promise<void>;
  resetPushStack?(): Promise<void>;
  onPagePopped?(listener: (tokens: string[]) => void): () => void;
}

export interface OrientationBridge {
  allowLandscape(on: boolean): void;
  rotate(to: "portrait" | "landscape"): void;
}

export interface TurnActivityBridge {
  start(attributes: TurnActivityAttributes, state: TurnActivityState): Promise<string | null>;
  update(id: string, state: TurnActivityState): Promise<void>;
  end(id: string, state: TurnActivityState, now?: boolean): Promise<void>;
  list(): Promise<Array<{ id: string; botId: string; threadId: string; startedAt: number }>>;
  onToken(listener: (token: { id: string; threadId: string; token: string; startedAt: number }) => void): () => void;
  /** iOS 17.2 and later. */
  onStartToken(listener: (token: string) => void): () => void;
  /** X25519 public key, base64url; null when the phone shows no previews. */
  lineKey(): Promise<string | null>;
}

export class SecretsLocked extends Error {
  constructor() {
    super("the keychain is locked");
    this.name = "SecretsLocked";
  }
}

export function waitForFront(platform: Pick<MobilePlatform, "onResume">, again: () => void, fallbackMs = 3_000): () => void {
  let done = false;
  const fire = () => { if (done) return; done = true; stop(); again(); };
  const stopResume = platform.onResume?.(fire);
  const timer = setTimeout(fire, fallbackMs);
  const stop = () => { clearTimeout(timer); stopResume?.(); };
  return () => { done = true; stop(); };
}

export interface MobilePlatform {
  kind: "ios" | "android" | "web";
  native: boolean;
  haptic(kind: HapticKind): void;
  onKeyboard?(listener: (frame: KeyboardFrame) => void): () => void;
  hideKeyboard?(): void;
  keyboardMode?(ride: boolean): void;
  setStatusBar?(style: "dark" | "light"): void;
  setAppearance?(scheme: "system" | "light" | "dark"): void;
  onBack?(listener: () => boolean): () => void;
  backAtRoot?(listener: () => boolean, atRoot: boolean): void;
  /** Android 14 and later. */
  backGesture?(listener: () => boolean, on: boolean): void;
  onBackGesture?(listener: (event: BackGestureEvent) => boolean): () => void;
  onAppUrl?(listener: (url: string) => boolean): () => void;
  onResume?(listener: () => void): () => void;
  keepScreenOn?(on: boolean): void;
  onPause?(listener: () => void): () => void;
  onNetworkChange?(listener: () => void): () => void;
  prefs: {
    get: (key: SavedName) => Promise<string | null>;
    set: (key: SavedName, value: string) => Promise<void>;
    remove: (key: SavedName) => Promise<void>;
  };
  secrets: {
    get: (key: SavedName) => Promise<string | null>;
    set: (key: SavedName, value: string) => Promise<void>;
    remove: (key: SavedName) => Promise<void>;
  };
  /** iOS. `anchor` is a frame in css px; null when closed without a pick. */
  showMenu?(anchor: { x: number; y: number; width: number; height: number }, items: SystemMenuAction[]): Promise<string | null>;
  chrome?: MobileChrome;
  /** iOS 26 and later. */
  controls?: SystemControls;
  dialogs?: SystemDialogs;
  camera?: CameraScanner;
  readClipboard?(): Promise<string | null>;
  writeClipboard?(text: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  closeBrowser?(): void;
  share?(data: { title?: string; text?: string; url?: string }): Promise<void>;
  shareFile?(file: File): Promise<void>;
  /** Without `prompt` the system's question never shows, and a phone not yet asked resolves null. */
  registerPush?(options?: { prompt?: boolean }): Promise<{ token: string; platform: "apns" | "fcm" } | null>;
  pushPermission?(): Promise<"granted" | "denied" | "prompt">;
  requestPushPermission?(): Promise<"granted" | "denied" | "prompt">;
  openPushSettings?(): Promise<void>;
  onNotificationOpen?(listener: (target: MobileOpenTarget) => void): () => void;
  onPushReceived?(listener: (target: MobileOpenTarget) => void): () => void;
  setViewingThread?(threadId: string | null): void;
  deliveredNotifications?(): Promise<DeliveredNotification[]>;
  removeDeliveredNotifications?(ids: readonly string[]): Promise<void>;
  setBadge?(count: number): void;
  pushPreviewKey?(): Promise<string | null>;
  /** Android draws its notifications from data-only pushes. */
  pushDraws?: boolean;
  cacheNotificationAvatars?(avatars: readonly NotificationAvatar[]): Promise<void>;
  onPhoneAction?(listener: (action: NativeAction) => void): () => void;
  launchOpens?(): boolean;
  turnActivity?: TurnActivityBridge;
  glass?: GlassBridge;
  menu?: MenuBridge;
  orientation?: OrientationBridge;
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
      // Chrome on Android honours vibrate, Safari on iOS ignores it.
      const pattern = kind === "error" ? [12, 40, 12] : kind === "medium" ? 14 : kind === "selection" ? 4 : 8;
      try { navigator.vibrate?.(pattern); } catch {}
      if (import.meta.env.DEV) document.documentElement.dataset.lastHaptic = `${kind}:${Date.now()}`;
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
