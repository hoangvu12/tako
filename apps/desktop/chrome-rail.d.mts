/** `window.takoDesktop.rail`. `expand` and `onSkin` are the sheet page's own, on this app's pages only. Each is absent on
 * an older app. */
export interface ChromeRailBridge {
  /** Stubs for pages of older releases: there is never a rail to hide, and no window frame to draw. */
  state?(): Promise<{ available: false; hidden: false }>;
  setHidden?(hidden: boolean): Promise<{ available: false; hidden: false }>;
  onState?(callback: (state: { available: boolean; hidden: boolean }) => void): () => void;
  onFramed?(callback: (framed: boolean) => void): () => void;
  drawsFrame?(drawn?: boolean): Promise<void>;
  expand?(on: boolean): Promise<void>;
  onSkin?(callback: (skin: string) => void): () => void;
}
