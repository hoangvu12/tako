import type { AmbientAct, AmbientSnapshot } from "../types";

export interface PointPick {
  id: number;
  app: string;
  /** Its program's icon, a base64 PNG. */
  icon: string | null;
  label: string;
}

/** Where the bar and its chat are drawn in their window (apps/desktop/point/placement.mjs), in screen pixels. */
export interface PointPlace {
  /** `y` is the edge that stays put while the bar grows: its bottom when `up`, else its top. `right` is as far as a long text reaches. */
  bar: { x: number; right: number; y: number; up: boolean };
  /** It grows from the bar's bottom edge when `up`, else from its top. `height` is its tallest. */
  chat: { x: number; height: number; up: boolean };
}

export interface PointState {
  /** Counts the times the bar was opened; 0 while it is away. */
  opening: number;
  isPointing: boolean;
  isChatting: boolean;
  isClosing: boolean;
  isDark: boolean;
  botId: string;
  place: PointPlace | null;
  picks: PointPick[];
}

export interface PointBarBridge {
  onBots(cb: (snapshot: AmbientSnapshot) => void): () => void;
  onState(cb: (state: PointState) => void): () => void;
  /** A click picked nothing. */
  onShake(cb: () => void): () => void;
  ready(): void;
  drawn(): void;
  pointer(isOnShape: boolean): void;
  bot(botId: string): void;
  held(keys: { adds: boolean; away: boolean }): void;
  pointAgain(): void;
  send(text: string): void;
  act(act: AmbientAct): void;
  openLink(url: string): void;
  openChat(): void;
  close(): void;
  gone(): void;
}
