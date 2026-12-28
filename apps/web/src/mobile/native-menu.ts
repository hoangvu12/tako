import type { GlassFrame } from "./glass/bridge";

export interface NativeMenuItem {
  key: string;
  title: string;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
}

export interface NativeMenuReaction { key: string; title: string; glyph: string; selected?: boolean }

export interface NativeMenuContent { items: NativeMenuItem[]; reactions?: NativeMenuReaction[] }

export interface NativeMenuArm {
  id: string;
  rect: GlassFrame;
  radii: number[];
  point?: { x: number; y: number };
  content?: NativeMenuContent;
}

export type NativeMenuEvent =
  | { type: "request"; id: string }
  | { type: "open"; id: string }
  | { type: "close"; id: string }
  | { type: "select"; id: string; key: string }
  | { type: "react"; id: string; key: string };

export interface MenuBridge {
  arm(options: NativeMenuArm): void;
  disarm(id?: string): void;
  resolve(id: string, content: NativeMenuContent): void;
  onEvent(listener: (event: NativeMenuEvent) => void): () => void;
}
