import type { ComposerWords, FlightTarget, FlightGlide } from "@/lib/composer-words";
import type { SlidePath } from "../layer-slide";
import type { HomeGlassState } from "./home";
import type { TakeoverGlassButtonId, TakeoverGlassState, SwipeReplyGlassState, PullRefreshGlassState, ViewerGlassState, FloatingPillGlassState } from "./overlays";

/** Css px from the top left of the screen. */
export interface GlassFrame { x: number; y: number; w: number; h: number }

export interface GlassHeader {
  back: GlassFrame | null;
  title: GlassFrame;
  right: GlassFrame | null;
  name: string;
  live: boolean;
  backLabel: string;
  titleLabel: string;
  rightLabel: string;
}

export type GlassButtonKind = "stop" | "mic" | "micSend" | "send" | "waits" | "followUp" | "keep" | "call" | "hangUp";
/** #rrggbb or #rrggbbaa. */
export interface GlassButton { kind: GlassButtonKind; disabled: boolean; label: string; fill?: string; ink?: string }

export interface GlassReply {
  text: string;
  label: string;
  clearLabel: string;
  thumbnail?: string;
}

export interface GlassAttachment {
  id: string;
  label: string;
  removeLabel: string;
  thumbnail?: string;
  uploading?: boolean;
  failed?: boolean;
  retryLabel?: string;
}

export interface GlassComposer {
  frame: GlassFrame;
  /** From the composer's bottom to the home indicator's edge or the keyboard's top. */
  gap: number;
  plus: boolean;
  plusLabel: string;
  placeholder: string;
  disabled: boolean;
  /** Installed apps still read the field. */
  voice: null;
  /** Apps before reply support ignore it. */
  reply?: GlassReply | null;
  /** Apps before attachment support ignore it. */
  attachments?: GlassAttachment[];
  buttons: GlassButton[];
  returnSends: boolean;
  /** Apps before 1.3 ignore it. */
  fontScale: number;
  room: number;
  answersSends?: boolean;
}

export interface GlassJump {
  frame: GlassFrame;
  /** From the button's bottom to the home indicator's edge or the keyboard's top. */
  gap: number;
  label: string;
}

export interface GlassState {
  dark: boolean;
  offset: number;
  handoff: boolean;
  accent: string;
  /** #rrggbb. */
  ground: string;
  header: GlassHeader | null;
  composer: GlassComposer | null;
  /** Apps before jump support ignore it. */
  jump?: GlassJump | null;
  jumpHandoff?: boolean;
  split?: boolean;
  /** Apps before 1.4 ignore it. */
  call?: boolean;
}

export type GlassEvent =
  | { type: "tap"; target: "back" | "title" | "right" | "plus" | "jump" | "clearReply" | "search" | "newBot" }
  | { type: "attachment"; id: string; action: "preview" | "remove" | "retry" }
  | { type: "takeoverTap"; target: TakeoverGlassButtonId }
  | { type: "takeoverMenu"; target: TakeoverGlassButtonId; key: string; text?: string }
  | { type: "viewerTap"; target: "close" | "share" }
  | { type: "pillTap"; slot: "top" | "bottom"; id: string; kind: "pill" | "action" | "dismiss" }
  /** Older apps never set `alternate`. */
  | { type: "button"; index: number; kind?: GlassButtonKind; alternate?: boolean; flight?: number }
  | { type: "text"; text: string; edit?: number }
  | { type: "words"; words: ComposerWords }
  | { type: "flight"; id: number; phase: "landed" }
  | { type: "submit"; flight?: number }
  | { type: "focus"; focused: boolean }
  | { type: "height"; height: number }
  | { type: "cleared"; id: number }
  | { type: "composer"; shown: boolean; reason?: string; frame?: GlassFrame; text?: ComposerWords }
  /** `duration` in seconds, `at` in epoch ms, `height` and `lift` in css px. */
  | { type: "keyboard"; height: number; duration?: number; at?: number; lift?: number; settled?: boolean };

export interface GlassBridge {
  /** Apps before 1.3.1 never answer with a `composer` event. */
  acks?: boolean;
  jump?: boolean;
  reply?: boolean;
  attachments?: boolean;
  update(state: GlassState): void;
  setText(text: string, seq: number, basedOnEdit: number): void;
  /** Older apps ignore `basedOnEdit`. */
  clearText?(id: number, basedOnEdit: number): void;
  setAvatar(data: string | null): void;
  focus(): void;
  blur(): void;
  clear(): void;
  /** `at` in epoch ms. */
  slide(path: SlidePath | null, at?: number): void;
  glyphs?(): Promise<GlassGlyphs>;
  flight?(target: FlightTarget): Promise<number | null>;
  endFlight?(id: number): void;
  shiftFlight?(id: number, dx: number, dy: number, glide: FlightGlide): void;
  planFlight?(target: FlightTarget | null): void;
  dropFlight?(): void;
  answerSend?(flight: number, took: boolean): void;
  /** Apps before 1.3 have no home bar. */
  home?(state: HomeGlassState | null): void;
  takeover?(state: TakeoverGlassState | null): void;
  swipeReply?(state: SwipeReplyGlassState | null, instant?: boolean): void;
  pullRefresh?(state: PullRefreshGlassState | null, instant?: boolean): void;
  viewer?(state: ViewerGlassState | null): void;
  pill?(slot: "top" | "bottom", state: FloatingPillGlassState | null, clearId?: string, instant?: boolean): void;
  onEvent(listener: (event: GlassEvent) => void): () => void;
}

/** `data` is a black-on-clear png data url; `w` and `h` in points. */
export interface GlassGlyph { data: string; w: number; h: number }
export type GlassGlyphs = Partial<Record<"back" | "right" | "jump", GlassGlyph>>;
