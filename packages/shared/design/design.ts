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
  /** Frames only: ids, back to front and in layout order. */
  children?: string[];
} & DesignStyle;

/** A Design as stored and sent: every node by id, so a change is the nodes it touched. */
export interface Design {
  v: 1;
  id: string;
  botId: string;
  name: string;
  /** Goes up by one with each block of code that changed something. */
  revision: number;
  createdAt: number;
  updatedAt: number;
  /** Ids of the top-level frames, back to front. Their `left` and `top` place them on the Canvas. */
  screens: string[];
  nodes: Record<string, DesignNode>;
}

export type DesignSummary = Pick<Design, "id" | "name" | "revision" | "updatedAt"> & { screens: number };
