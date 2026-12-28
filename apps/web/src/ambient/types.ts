import type { ScreenPick } from "../../../../packages/shared/screen-pick";
import type { TakoColor } from "../../../../packages/shared/wire";
import type { PointBarBridge } from "./point/types";
import type { AmbientLabels } from "./say";

export type AmbientStatus = "idle" | "thinking" | "working" | "talking" | "needs-you" | "done" | "error";
export type AmbientWait = "question" | "approval" | "sign-in" | "password" | "connect" | "review" | "other";
export type AmbientStep = "thinking" | "reply" | "read" | "fetch" | "web" | "search" | "command" | "write" | "edit" | "tool";

export interface AmbientBot {
  id: string;
  threadId: string;
  name: string;
  color: TakoColor;
  ink?: string;
  look: string | null;
  body?: string | null;
  face: "white" | "black" | null;
  avatar: string | null;
  status: AmbientStatus;
  detail: string;
  line: string;
  at: number;
  unread: boolean;
  asks: number;
  approval: { requestId: string; threadId: string; title: string } | null;
  waits: AmbientWait | null;
  question: { requestId: string; threadId: string; title: string; choices: string[]; custom?: boolean } | null;
  step?: AmbientStep | null;
  /** The person watched this turn or this news in the app's own focused window: nothing here to catch their eye. */
  quiet?: boolean;
  since?: number;
  scheduled?: boolean;
  ran?: number;
  chat?: readonly AmbientMessage[];
  streaming?: string;
  inSidebar?: boolean;
  hasMore?: boolean;
}

export interface AmbientViewing {
  botId: string;
  limit: number;
  /** The messages as they were written too, not only their plain words. */
  written?: boolean;
}

export interface AmbientMessage {
  id: string;
  from: "you" | "bot";
  text: string;
  at: number;
  written?: string;
  sendId?: string;
}

export interface AmbientSnapshot {
  bots: AmbientBot[];
  labels: AmbientLabels;
  lang: string;
  main?: string;
  /** The app's window shows the first run or the places hub: the surfaces stay closed. */
  away?: true;
}

export type AmbientAct =
  | { kind: "reply"; botId: string; threadId: string; text: string }
  | { kind: "allow" | "deny"; botId: string; threadId: string; requestId: string }
  | { kind: "answer"; botId: string; threadId: string; requestId: string; text: string }
  | { kind: "stop"; botId: string; threadId: string }
  | { kind: "new-bot" };

export interface PointAct {
  kind: "point";
  botId: string;
  threadId: string;
  sendId: string;
  text: string;
  picks: Array<{ record: Omit<ScreenPick, "picture" | "number">; picture: { type: "image/png" | "image/jpeg"; bytes: Uint8Array<ArrayBuffer> } }>;
}

export interface IslandLayout {
  surface: "island";
  width: number;
  height: number;
  collapsed: { kind: "notch" | "pill"; width: number; height: number; top: number; notch: number; notchHeight: number };
  tile: number;
  size: "small" | "medium" | "large";
}

export interface DockLayout {
  surface: "dock";
  width: number;
  height: number;
  body: number;
  top: number;
  dock: { cell: number; tile: number; column: number; open: number; pad: number; ear: number; sliver: number; margin: number; overhang?: number };
  order: string[];
}

export interface AmbientPrefs {
  available: boolean;
  platform: string;
  island: boolean;
  dock: boolean;
  size: "small" | "medium" | "large";
  display: "active" | "built-in" | "main";
  order: string[];
  displays: Array<{ id: number; internal: boolean; label: string }>;
}

export interface AmbientBridge {
  surface: "island" | "dock" | "";
  onState(cb: (snapshot: AmbientSnapshot) => void): () => void;
  onLayout(cb: (layout: IslandLayout | DockLayout) => void): () => void;
  /** True while the person is in another app or away. */
  onStill?(cb: (still: boolean) => void): () => void;
  pointer(on: boolean): void;
  typing?(on: boolean): void;
  settled?(): void;
  /** The chat this surface shows now, so that bot's summary carries a long stretch of it. */
  viewing?(viewing: AmbientViewing | null): void;
  /** Present only while main traces the surfaces (`TAKO_AMBIENT_TRACE`). */
  trace?(event: string, detail?: string): void;
  open(botId: string, threadId: string): void;
  act(act: AmbientAct): void;
  order(ids: string[]): void;
  ready(): void;
  onSeen?(cb: (keys: string[]) => void): () => void;
  seen?(keys: string[]): void;
}

export interface AmbientAppBridge {
  prefs(): Promise<AmbientPrefs>;
  set(change: Partial<Pick<AmbientPrefs, "island" | "dock" | "size" | "display">>): Promise<AmbientPrefs>;
  wanted(): Promise<boolean>;
  onWanted(cb: (wanted: boolean) => void): () => void;
  publish(snapshot: AmbientSnapshot): void;
  onAct(cb: (act: AmbientAct | PointAct) => void): () => void;
  onViewing?(cb: (viewing: AmbientViewing | null) => void): () => void;
}

export interface DesktopBotsBridge {
  busy(names: string[]): void;
  onQuitHint(cb: (names: string[]) => void): () => void;
  onStop(cb: (command: { all: boolean }) => void): () => void;
}

declare global {
  interface Window {
    ambient?: AmbientBridge;
    point?: PointBarBridge;
  }
}
