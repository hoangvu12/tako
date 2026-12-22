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
  font: 'the name of a web font, such as "Playfair Display"',
  image: 'a link, a file in your folder, a file attached to the chat, or a "data:" address',
  imageLayer: 'one image, such as url("https://example.com/sky.jpg")',
  spot: 'one or two of "left", "center", "right", "top", "bottom", pixels and percentages, such as "center" or "50% 0%"',
  coverage: '"cover", "contain", or a width with or without a height, such as "40px" or "100% auto"',
  icon: 'the name of a Lucide or Phosphor icon, such as "lucide:arrow-right" or "phosphor:heart-fill"',
  outline: 'an SVG path, such as "M4 12h16"',
  viewBox: 'four numbers, such as "0 0 24 24"',
  paint: 'a CSS colour, or "none"',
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
  fontFamily: "font",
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
  src: "image",
  objectFit: ["fill", "contain", "cover", "none", "scale-down"],
  objectPosition: "spot",
  backgroundImage: "imageLayer",
  backgroundSize: "coverage",
  backgroundPosition: "spot",
  backgroundRepeat: ["repeat", "repeat-x", "repeat-y", "no-repeat"],
  icon: "icon",
  d: "outline",
  viewBox: "viewBox",
  fill: "paint",
  fillRule: ["nonzero", "evenodd"],
  stroke: "paint",
  strokeWidth: "number",
  strokeLinecap: ["butt", "round", "square"],
  strokeLinejoin: ["miter", "round", "bevel"],
} as const satisfies Record<string, DesignValueKind>;

export type DesignProperty = keyof typeof DESIGN_PROPERTIES;

export const isProperty = (name: string): name is DesignProperty => Object.hasOwn(DESIGN_PROPERTIES, name);

/** Where a node is: a Screen lies on the Canvas, an inner text inside another text, and everything else inside a Screen. */
export type DesignPlace = "screen" | "frame" | "text" | "innerText" | "image" | "icon" | "path";

const places = <Property extends DesignProperty>(on: readonly DesignPlace[], ...properties: Property[]) =>
  Object.fromEntries(properties.map((property) => [property, on])) as Record<Property, readonly DesignPlace[]>;

const IN_A_FRAME = ["frame", "text", "image", "icon", "path"] as const;

/** The places a property counts in, as CSS has it. Anywhere else it is an error. */
export const DESIGN_PROPERTY_PLACES: Record<DesignProperty, readonly DesignPlace[]> = {
  ...places(["screen", ...IN_A_FRAME], "left", "top", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "position", "opacity"),
  ...places(IN_A_FRAME, "right", "bottom", "zIndex", "margin", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "justifySelf", "gridColumn", "gridRow", "filter", "transform"),
  ...places(["screen", "frame"], "display", "flexDirection", "flexWrap", "justifyContent", "alignItems", "alignContent", "justifyItems",
    "gridTemplateColumns", "gridTemplateRows", "gridAutoColumns", "gridAutoRows", "gridAutoFlow", "gap", "padding", "overflow",
    "background", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat"),
  ...places(["screen", "frame", "image"], "aspectRatio", "border", "borderTop", "borderRight", "borderBottom", "borderLeft", "borderRadius"),
  ...places(["frame", "image"], "boxShadow"),
  ...places(["frame"], "backdropFilter"),
  ...places(["text"], "textShadow", "lineHeight", "textAlign", "whiteSpace", "lineClamp"),
  ...places(["text", "innerText"], "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "textTransform", "textDecoration"),
  ...places(["text", "innerText", "icon"], "color"),
  ...places(["image"], "src", "objectFit", "objectPosition"),
  ...places(["icon"], "icon"),
  ...places(["path"], "d", "viewBox", "fill", "fillRule", "stroke", "strokeLinecap", "strokeLinejoin"),
  ...places(["icon", "path"], "strokeWidth"),
};

/** What a node can't be drawn without. */
export const NEEDED: Partial<Record<DesignPlace, readonly DesignProperty[]>> = { image: ["src"], icon: ["icon"], path: ["d", "viewBox"] };
