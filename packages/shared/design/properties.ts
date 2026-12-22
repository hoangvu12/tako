/** What the values of a kind look like. Errors and the command guide say it in these words. */
export const DESIGN_VALUE_KINDS = {
  size: 'a number of pixels, a percentage such as "50%", or "auto"',
  limit: 'a number of pixels, or a percentage such as "50%"',
  offset: 'a number of pixels or a percentage, also below 0, or "auto"',
  length: "a number of pixels above 0",
  lengths: 'one to four numbers of pixels or percentages, such as "12px 24px"',
  margins: 'one to four numbers of pixels or percentages, also below 0, or "auto", such as "0 auto"',
  gaps: 'a number of pixels, or two for rows and columns, such as "8px 16px"',
  corners: 'one to four numbers of pixels or percentages, from the top left corner on, such as "16px 16px 0 0"',
  number: "a number, 0 or more",
  share: "a number from 0 to 1",
  whole: "a whole number",
  count: "a whole number, 1 or more",
  weight: "a number from 1 to 1000",
  ratio: 'a number, or a ratio such as "16 / 9"',
  tracks: 'sizes in pixels, "%", "fr", "auto", "min-content", "max-content", "minmax()" and "repeat()", such as "240px 1fr" or "repeat(3, 1fr)"',
  autoTracks: 'sizes in pixels, "%", "fr", "auto", "min-content", "max-content" and "minmax()", such as "80px" or "minmax(80px, auto)"',
  span: 'a line number, "span 2", or a start and an end such as "1 / 3" or "1 / -1"',
  color: 'a CSS colour, such as "#1f2937"',
  background: 'a CSS colour, or "linear-gradient()", "radial-gradient()" and "conic-gradient()", such as "linear-gradient(135deg, #f97316, #db2777)"',
  border: 'a width, "solid", "dashed" or "dotted", and a colour, such as "1px solid #e5e7eb"',
  shadows: 'shadows such as "0 8px 24px #0000001f", with a comma between two; "inset" puts one inside',
  textShadows: 'shadows such as "0 1px 2px #00000066", with a comma between two',
  blur: '"blur()" with a number of pixels, such as "blur(12px)"',
  transform: '"rotate()", "translate()", "scale()" and "skew()", such as "rotate(-4deg)"',
  lineHeight: 'a number of times the font size below 10, such as 1.4, or pixels such as "24px"',
  spacing: 'a number of pixels, or a share of the font size such as "-0.02em"',
} as const;

export type DesignValueKind = keyof typeof DESIGN_VALUE_KINDS | readonly string[];

const ALONG = ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"] as const;
const ACROSS = ["stretch", "flex-start", "center", "flex-end"] as const;

/** Every CSS property a Design supports. The check, the layout, the drawing and the command guide all read this table. */
export const DESIGN_PROPERTIES = {
  position: ["relative", "absolute"],
  left: "offset",
  top: "offset",
  right: "offset",
  bottom: "offset",
  zIndex: "whole",
  width: "size",
  height: "size",
  minWidth: "limit",
  minHeight: "limit",
  maxWidth: "limit",
  maxHeight: "limit",
  aspectRatio: "ratio",
  margin: "margins",
  flexGrow: "number",
  flexShrink: "number",
  flexBasis: "size",
  alignSelf: ACROSS,
  justifySelf: ACROSS,
  gridColumn: "span",
  gridRow: "span",
  display: ["flex", "grid"],
  flexDirection: ["row", "column"],
  flexWrap: ["nowrap", "wrap"],
  justifyContent: ALONG,
  alignItems: ACROSS,
  alignContent: ["stretch", ...ALONG],
  justifyItems: ACROSS,
  gridTemplateColumns: "tracks",
  gridTemplateRows: "tracks",
  gridAutoColumns: "autoTracks",
  gridAutoRows: "autoTracks",
  gridAutoFlow: ["row", "column", "row dense", "column dense"],
  gap: "gaps",
  padding: "lengths",
  overflow: ["visible", "hidden"],
  background: "background",
  border: "border",
  borderTop: "border",
  borderRight: "border",
  borderBottom: "border",
  borderLeft: "border",
  borderRadius: "corners",
  boxShadow: "shadows",
  backdropFilter: "blur",
  opacity: "share",
  filter: "blur",
  transform: "transform",
  color: "color",
  fontFamily: ["Inter", "Geist", "Geist Mono"],
  fontSize: "length",
  fontWeight: "weight",
  fontStyle: ["normal", "italic"],
  letterSpacing: "spacing",
  textTransform: ["none", "uppercase", "lowercase", "capitalize"],
  textDecoration: ["none", "underline", "line-through"],
  textShadow: "textShadows",
  lineHeight: "lineHeight",
  textAlign: ["left", "center", "right"],
  whiteSpace: ["pre-wrap", "nowrap"],
  lineClamp: "count",
} as const satisfies Record<string, DesignValueKind>;

export type DesignProperty = keyof typeof DESIGN_PROPERTIES;

/** Where a node is: a Screen lies on the Canvas, a frame and a text inside a Screen, an inner text inside another text. */
export type DesignPlace = "screen" | "frame" | "text" | "innerText";

const places = <Property extends DesignProperty>(on: readonly DesignPlace[], ...properties: Property[]) =>
  Object.fromEntries(properties.map((property) => [property, on])) as Record<Property, readonly DesignPlace[]>;

/** The places a property counts in, as CSS has it. Anywhere else it is an error. */
export const DESIGN_PROPERTY_PLACES: Record<DesignProperty, readonly DesignPlace[]> = {
  ...places(["screen", "frame", "text"], "left", "top", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "aspectRatio", "position", "opacity"),
  ...places(["frame", "text"], "right", "bottom", "zIndex", "margin", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "justifySelf", "gridColumn", "gridRow", "filter", "transform"),
  ...places(["screen", "frame"], "display", "flexDirection", "flexWrap", "justifyContent", "alignItems", "alignContent", "justifyItems",
    "gridTemplateColumns", "gridTemplateRows", "gridAutoColumns", "gridAutoRows", "gridAutoFlow", "gap", "padding", "overflow",
    "background", "border", "borderTop", "borderRight", "borderBottom", "borderLeft", "borderRadius"),
  ...places(["frame"], "boxShadow", "backdropFilter"),
  ...places(["text"], "textShadow", "lineHeight", "textAlign", "whiteSpace", "lineClamp"),
  ...places(["text", "innerText"], "color", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "textTransform", "textDecoration"),
};
