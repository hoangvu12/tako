import type { DesignProperty } from "./properties.ts";

export type DrawnNodeType = "frame" | "text" | "image" | "icon" | "path";

/** A `part` is one place of a Shared part. */
export type DesignNodeType = DrawnNodeType | "part";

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
  /** Text nodes only, set by the server: what its letters are looked up in, in this order. A font the apps carry goes by name,
   * such as `emoji`, and one the server keeps as `roboto_5.3.1_wght-normal:latin,latin-ext`: family, version, weight and style,
   * and the files with parts of its alphabet. Absent when Inter alone has all its letters. */
  fonts?: string;
  /** Icon nodes only, set by the server: what the icon draws, as an SVG path. */
  outline?: string;
  /** Nodes of type `part` only: the id of the Shared part's outermost node. What the placement says itself goes on top of that node. */
  part?: string;
  /** Nodes of type `part` only: what looks different inside this one. */
  changes?: DesignDifferences;
} & DesignStyle;

/** What one placement of a Shared part shows differently in one node. `display: "none"` leaves the node out. */
export type DesignDifference = Partial<Omit<DesignNode, "id" | "type" | "children" | "part">>;

/** By the id the node has in the Shared part. */
export type DesignDifferences = Record<string, DesignDifference>;

/** Named values, such as `{ "--accent": "#e4572e", "--space": 12 }`. A property uses one as `var(--accent)`, and so can another named value. */
export type DesignVariables = Record<string, string | number>;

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
  /** Ids of the outermost nodes of the Shared parts. Their names are unique, and they lie nowhere on the Canvas. */
  parts?: string[];
  variables?: DesignVariables;
  /** The nodes of Screens and of Shared parts. `plainDesign` turns placements and named values into nodes that can be drawn. */
  nodes: Record<string, DesignNode>;
}

export interface DesignPictureFile { file: string; w: number; h: number }

export interface DesignSummary extends Pick<Design, "id" | "name" | "revision" | "updatedAt"> {
  screens: number;
  /** All Screens as they were when the last job ended. Absent before the first one has, and when there was no Screen then. */
  picture?: DesignPictureFile;
}
