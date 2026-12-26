/** `window.takoDesktop.rail`. `expand` and `onSkin` are the sheet page's own, on this app's pages only. Each is absent on
 * an older app. */
export interface ChromeRailBridge {
  expand?(on: boolean): Promise<void>;
  onSkin?(callback: (skin: string) => void): () => void;
}
