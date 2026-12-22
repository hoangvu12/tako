import type { DesignProperty } from "./properties.ts";

export type DesignNodeType = "frame" | "text";

export type DesignStyle = Partial<Record<DesignProperty, string | number>>;

/** One node. Its look sits on the node itself, under CSS property names; a number is in pixels. */
export type DesignNode = {
  id: string;
  type: DesignNodeType;
  name?: string;
  /** Text nodes only. */
  text?: string;
  /** Ids, back to front and in layout order. A text has them instead of `text` when it is made of texts that look different. */
  children?: string[];
} & DesignStyle;

/** A Design as stored and sent: every node by id, so a change is the nodes it touched. */
export interface Design {
  v: 1;
  id: string;
  botId: string;
  name: string;
  /** Goes up by one with each block of code that changed something, and when the person renames it. */
  revision: number;
  createdAt: number;
  /** When a block last changed it. */
  updatedAt: number;
  /** Ids of the top-level frames, back to front. Their `left` and `top` place them on the Canvas. */
  screens: string[];
  nodes: Record<string, DesignNode>;
}

export interface DesignPictureFile { file: string; w: number; h: number }

export interface DesignSummary extends Pick<Design, "id" | "name" | "revision" | "updatedAt"> {
  screens: number;
  /** All Screens as they were when the last job ended. Absent before the first one has, and when there was no Screen then. */
  picture?: DesignPictureFile;
}
