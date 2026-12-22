import { MEDIA_PROPERTIES, type MediaValueKind } from "./media-properties.ts";

/** What a property accepts: `size` is a length, a percentage or "auto"; `lengths` is one to four lengths. */
export type DesignValueKind = "size" | "length" | "lengths" | "number" | "color" | MediaValueKind | readonly string[];

/** Every CSS property a Design supports. The check, the layout, the drawing and the command guide all read this table. */
export const DESIGN_PROPERTIES = {
  left: "length",
  top: "length",
  width: "size",
  height: "size",
  flexDirection: ["row", "column"],
  justifyContent: ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"],
  alignItems: ["stretch", "flex-start", "center", "flex-end"],
  flexGrow: "number",
  gap: "length",
  padding: "lengths",
  background: "color",
  borderRadius: "length",
  color: "color",
  fontFamily: "font",
  fontSize: "length",
  fontWeight: "number",
  lineHeight: "number",
  textAlign: ["left", "center", "right"],
  ...MEDIA_PROPERTIES,
} as const satisfies Record<string, DesignValueKind>;

export type DesignProperty = keyof typeof DESIGN_PROPERTIES;
