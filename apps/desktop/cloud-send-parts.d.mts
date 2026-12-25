export type MoveKind = "routine" | "call" | "webhook" | "app-event" | "tracked-tasks";
export type SendKind = "bot" | MoveKind;

export declare const BOT_PARTS: Readonly<Record<string, readonly string[]>>;
export declare const MOVE_BOT_PARTS: Readonly<Record<string, readonly string[]>>;
export declare const PICTURE_PART: "picture";
export declare const EMPTY: "-";
export declare const itemKey: Readonly<{
  bot(id: string): string;
  moved(kind: MoveKind, id: string): string;
}>;
