export const MEDIA_VALUE_KINDS = {
  image: 'a link, a file in your folder, a file attached to the chat, or a "data:" address',
  imageLayer: 'one image, such as url("https://example.com/sky.jpg")',
  spot: 'one or two of "left", "center", "right", "top", "bottom", pixels and percentages, such as "center" or "50% 0%"',
  coverage: '"cover", "contain", or a width with or without a height, such as "40px" or "100% auto"',
  icon: 'the name of a Lucide or Phosphor icon, such as "lucide:arrow-right" or "phosphor:heart-fill"',
  outline: 'an SVG path, such as "M4 12h16"',
  viewBox: 'four numbers, such as "0 0 24 24"',
  paint: 'a CSS colour, or "none"',
  font: 'the name of a web font, such as "Playfair Display"',
} as const;

export type MediaValueKind = keyof typeof MEDIA_VALUE_KINDS;

export const MEDIA_PROPERTIES = {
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
} as const;

export const MEDIA_PLACES = {
  ...on(["image"], "src", "objectFit", "objectPosition"),
  ...on(["screen", "frame"], "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat"),
  ...on(["icon"], "icon"),
  ...on(["path"], "d", "viewBox", "fill", "fillRule", "stroke", "strokeLinecap", "strokeLinejoin"),
  ...on(["icon", "path"], "strokeWidth"),
};

function on<Place extends string, Property extends keyof typeof MEDIA_PROPERTIES>(places: readonly Place[], ...properties: Property[]) {
  return Object.fromEntries(properties.map((property) => [property, places])) as Record<Property, readonly Place[]>;
}

export const NEEDED = { image: ["src"], icon: ["icon"], path: ["d", "viewBox"] } as const;
