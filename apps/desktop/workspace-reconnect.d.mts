/** A chat list as last seen on a server: bot names and chat titles only (no message text). */
export interface WorkspaceFrame {
  at: number;
  bots: Array<{ id: string; name: string; chats: Array<{ id: string; title: string }> }>;
}

/** What the reconnect page shows while the chosen server isn't answering. `nextAt`: when it is looked at again (this
 * computer's clock), null while a look is under way (`checking`). `places`: the other workspaces the person may open. */
export interface ReconnectView {
  name: string;
  /** The server's address, for a person checking they typed it right. */
  host: string;
  /** Added by hand and never opened: it can't be reached yet, and there is nothing it showed before. */
  neverConnected?: boolean;
  attempt: number;
  nextAt: number | null;
  checking: boolean;
  frame?: WorkspaceFrame;
  places: Array<{ id: string; name: string; local?: boolean }>;
}

/** The reconnect page's bridge (preload `reconnect`): this app's own page at RECONNECT_PATH only. */
export interface ReconnectBridge {
  state(): Promise<ReconnectView | null>;
  onState(callback: (view: ReconnectView | null) => void): () => void;
  retry(): Promise<ReconnectView | null>;
  open(id: string): Promise<unknown>;
  remove(): Promise<unknown>;
}
