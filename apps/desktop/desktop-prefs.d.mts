/** The app's language on this computer, one pick for every page its window shows. */
export interface DesktopLanguageBridge {
  /** A locale code, "" to follow the system, or null until one is picked on this computer. */
  choice(): string | null;
  set(language: string): Promise<boolean>;
  /** A pick made on another page of this desktop. */
  onChange(listener: (language: string) => void): () => void;
}
export interface DesktopPrefs {
  language(): string | null;
  /** False for anything that is not a locale code or "". */
  setLanguage(language: unknown): boolean;
  talkShortcut(): boolean;
  setTalkShortcut(enabled: boolean): void;
  screensShared(): boolean;
  setScreensShared(on: boolean): void;
  talkKey(): import("./talk-shortcut.mjs").TalkKeyId;
  /** False, and nothing saved, for anything but a key id in talk-keys.mjs. */
  setTalkKey(id: unknown): boolean;
  pointShortcut(): boolean;
  setPointShortcut(enabled: boolean): void;
  pointKey(): import("./point/point-shortcut.mjs").PointKeyId;
  setPointKey(id: unknown): void;
  pointChatSize(): { width?: number; height?: number };
  setPointChatSize(size: { width?: number; height?: number }): void;
  /** The Quick asks chat made on this server (keyed by its data folder), null until one is saved. */
  quickAsksChat(server: string): { botId: string; threadId: string } | null;
  setQuickAsksChat(server: string, chat: { botId: string; threadId: string }): void;
}
export declare function registerDesktopPrefs(options: {
  prefs: DesktopPrefs;
  ipcMain: { handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void; on(channel: string, listener: (event: { returnValue?: unknown }) => void): void };
  page(event: unknown): "local" | "server" | null;
  languageChanged?(language: string, sender: unknown): void;
}): void;
