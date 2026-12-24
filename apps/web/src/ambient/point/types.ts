import type { AmbientAct, AmbientSnapshot } from "../types";
import type { BoxDip, ChosenSize } from "./placement";

export interface PointPick {
  id: number;
  app: string;
  /** Its program's icon, a base64 PNG. */
  icon: string | null;
  label: string;
}

export interface PointPlaceDip {
  /** The window covers it. */
  work: BoxDip;
  anchor: BoxDip | null;
}

export interface PointMessage {
  id: string;
  botId: string;
  threadId: string;
  text: string;
}

export interface PointSent {
  picks: PointPick[];
  hasLostPicks: boolean;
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
  chosenSize: ChosenSize;
  picks: PointPick[];
}

export interface PointBarBridge {
  onBots(cb: (snapshot: AmbientSnapshot) => void): () => void;
  onState(cb: (state: PointState) => void): () => void;
  onShake(cb: () => void): () => void;
  ready(): void;
  placeDrawn(): void;
  pointer(isOnShape: boolean): void;
  /** The part of the window anything is drawn in, or the whole window. */
  reach(part: BoxDip | null): void;
  /** Whether the box stays where the person put it, or beside the pick. */
  put(isPut: boolean): void;
  /** The held box is to go to the screen the pointer is on. */
  carry(): void;
  keepSize(size: ChosenSize): void;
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
