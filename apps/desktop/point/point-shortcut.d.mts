export type PointKeyId = "alt-space" | "ctrl-shift-space" | "alt-shift-space" | "ctrl-alt-space";
export interface PointShortcutState {
  /** False until this window shows a page whose bots can be asked. */
  available: boolean;
  enabled: boolean;
  key: PointKeyId;
  keys: { id: PointKeyId; label: string }[];
  /** On, but another program holds the keys. */
  taken: boolean;
}
export interface PointBridge {
  shortcut(): Promise<PointShortcutState>;
  setShortcut(change: { enabled?: boolean; key?: PointKeyId }): Promise<PointShortcutState>;
  /** Puts this window away and starts pointing, to ask this bot. */
  start(botId: string): Promise<void>;
}
