import type { AmbientAct, AmbientSnapshot } from "../types";

export interface PointPick {
  id: number;
  app: string;
  /** Its program's icon, a base64 PNG. */
  icon: string | null;
  label: string;
}

export interface PointPlaceDip {
  /** `fixedEdge` is the bar's bottom when `up`, else its top. `right` is as far as a long text reaches. */
  bar: { x: number; right: number; fixedEdge: number; up: boolean };
  /** It grows from the bar's bottom edge when `up`, else from its top. `height` is its tallest. */
  chat: { x: number; height: number; up: boolean };
}

export interface PointMessage {
  id: string;
  botId: string;
  threadId: string;
  text: string;
}

export interface PointSent {
  picks: PointPick[];
  /** Something that was picked could not be read, or was no longer what was outlined. */
  isShort: boolean;
  isSent: boolean;
}

export interface PointState {
  /** Counts the times the bar was opened; 0 while it is away. */
  opening: number;
  isPointing: boolean;
  isChatting: boolean;
  isClosing: boolean;
  isDark: boolean;
  botId: string;
  place: PointPlaceDip | null;
  picks: PointPick[];
}

export interface PointBarBridge {
  onBots(cb: (snapshot: AmbientSnapshot) => void): () => void;
  onState(cb: (state: PointState) => void): () => void;
  onShake(cb: () => void): () => void;
  ready(): void;
  placeDrawn(): void;
  pointer(isOnShape: boolean): void;
  bot(botId: string): void;
  held(keys: { adds: boolean; away: boolean }): void;
  pointAgain(): void;
  /** Resolves once every pick is read. */
  send(message: PointMessage): Promise<PointSent>;
  act(act: AmbientAct): void;
  openLink(url: string): void;
  openChat(): void;
  close(): void;
  gone(): void;
}
