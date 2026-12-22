import type { DesignStyle } from "../../../packages/shared/design/design.ts";
import type { DesignProperty } from "../../../packages/shared/design/properties.ts";
import type { Stored } from "../../../packages/shared/design/values.ts";
import { four, split } from "../../../packages/shared/design-drawing/css/lengths.ts";
import type { StoredValue } from "./values.ts";

export type Changes = Partial<Record<DesignProperty, Stored | undefined>>;

export interface Shorthand {
  storedAs: readonly DesignProperty[];
  takes: string;
  changes(value: unknown, node: DesignStyle, stored: StoredValue): Changes | null;
}

const isNothing = (value: unknown) => value === null || value === undefined;
const listOf = (value: Stored) => split(String(value), " ");

const without = (...properties: DesignProperty[]): Changes => Object.fromEntries(properties.map((property) => [property, undefined]));

function partOf(property: "padding" | "margin" | "borderRadius" | "gap", index: number, takes: string): Shorthand {
  return {
    storedAs: [property],
    takes,
    changes(value, node, stored) {
      const part = isNothing(value) ? 0 : stored(property, value);
      if (isNothing(part) || listOf(part!).length > 1) return null;
      const parts = four(listOf(node[property] ?? 0)).slice(0, property === "gap" ? 2 : 4);
      parts[index] = String(part);
      const whole = stored(property, parts.join(" "));
      return isNothing(whole) ? null : { [property]: whole! };
    },
  };
}

const BORDERS = ["borderTop", "borderRight", "borderBottom", "borderLeft"] as const;
const BORDER = 'a width, a style and a colour, such as "1px solid #e5e7eb"';

const allBorders: Shorthand = {
  storedAs: ["border"],
  takes: BORDER,
  changes(value, _node, stored) {
    const border = isNothing(value) ? undefined : stored("border", value);
    return border === null ? null : { ...without(...BORDERS), border };
  },
};

const oneBorder = (side: (typeof BORDERS)[number]): Shorthand => ({
  storedAs: [side],
  takes: BORDER,
  changes(value, node, stored) {
    const border = isNothing(value) ? undefined : stored(side, value);
    if (border === null) return null;
    const sides = BORDERS.map((each) => (each === side ? border : node[each] ?? node.border));
    if (sides.every((each) => each === border)) return { ...without(...BORDERS), border };
    return { border: undefined, ...Object.fromEntries(BORDERS.map((each, i) => [each, sides[i]])) };
  },
});

const FLEX_WORDS = new Map<string, Changes>([["none", { flexGrow: undefined, flexShrink: 0, flexBasis: undefined }], ["auto", { flexGrow: 1, flexShrink: undefined, flexBasis: undefined }]]);

const flex: Shorthand = {
  storedAs: ["flexGrow", "flexShrink", "flexBasis"],
  takes: 'a number such as 1, "none", "auto", or grow, shrink and basis such as "0 0 240px"',
  changes(value, _node, stored) {
    if (isNothing(value)) return without("flexGrow", "flexShrink", "flexBasis");
    const [first, second = "1", third = "0%", ...more] = split(String(value), " ");
    const word = FLEX_WORDS.get(String(value).trim());
    const [flexGrow, flexShrink, flexBasis] = [stored("flexGrow", first), stored("flexShrink", second), stored("flexBasis", third)];
    return word ?? (more.length || isNothing(flexGrow) || isNothing(flexShrink) || isNothing(flexBasis) ? null : { flexGrow: flexGrow!, flexShrink: flexShrink!, flexBasis: flexBasis! });
  },
};

const inset: Shorthand = {
  storedAs: ["top", "right", "bottom", "left"],
  takes: 'one to four numbers of pixels or percentages, such as 0 or "auto 0 0 0"',
  changes(value, _node, stored) {
    if (isNothing(value)) return without("top", "right", "bottom", "left");
    const edges = stored("margin", value);
    if (isNothing(edges)) return null;
    const [top, right, bottom, left] = four(listOf(edges!).map((edge) => stored("top", edge)!));
    return { top, right, bottom, left };
  },
};

const placeItems: Shorthand = {
  storedAs: ["alignItems", "justifyItems"],
  takes: '"stretch", "flex-start", "center" or "flex-end", or two of them',
  changes(value, _node, stored) {
    if (isNothing(value)) return without("alignItems", "justifyItems");
    const [across, along = across, ...more] = split(String(value), " ");
    const [alignItems, justifyItems] = [stored("alignItems", across), stored("justifyItems", along)];
    return more.length || isNothing(alignItems) || isNothing(justifyItems) ? null : { alignItems: alignItems!, justifyItems: justifyItems! };
  },
};

type Layers = { gradients: Stored[]; color?: Stored };

function layersIn(background: Stored | undefined, stored: StoredValue): Layers {
  const layers = background === undefined ? [] : split(String(background), ",");
  const isColor = (layer: string) => stored("color", layer) !== null;
  return { gradients: layers.filter((layer) => !isColor(layer)), color: layers.find(isColor) };
}

function withLayers({ gradients, color }: Layers, stored: StoredValue): Changes | null {
  const layers = [...gradients, ...(color === undefined ? [] : [color])];
  const background = layers.length ? stored("background", layers.join(", ")) : undefined;
  return background === null ? null : { background };
}

const isNone = (value: unknown) => isNothing(value) || value === "none";

function withGradients(value: unknown, node: DesignStyle, stored: StoredValue): Changes | null {
  const background = isNone(value) ? undefined : stored("background", value);
  if (background === null) return null;
  const { gradients, color } = layersIn(background, stored);
  return color === undefined ? withLayers({ ...layersIn(node.background, stored), gradients }, stored) : null;
}

const backgroundColor: Shorthand = {
  storedAs: ["background"],
  takes: 'a CSS colour, such as "#1f2937"',
  changes(value, node, stored) {
    const color = isNone(value) ? undefined : stored("color", value);
    return color === null ? null : withLayers({ ...layersIn(node.background, stored), color }, stored);
  },
};

const backgroundImage: Shorthand = {
  storedAs: ["backgroundImage", "background"],
  takes: 'one image such as url("https://example.com/sky.jpg"), or gradients such as "linear-gradient(135deg, #f97316, #db2777)"',
  changes(value, node, stored) {
    const image = isNothing(value) ? null : stored("backgroundImage", value);
    if (image) return { backgroundImage: image };
    const changes = withGradients(value, node, stored);
    return changes && { ...changes, backgroundImage: undefined };
  },
};

const CORNER = 'a number of pixels, or a percentage such as "50%"', SIDE = CORNER;

export const SHORTHANDS: ReadonlyMap<string, Shorthand> = new Map(Object.entries({
  flex,
  inset,
  placeItems,
  paddingTop: partOf("padding", 0, SIDE), paddingRight: partOf("padding", 1, SIDE), paddingBottom: partOf("padding", 2, SIDE), paddingLeft: partOf("padding", 3, SIDE),
  marginTop: partOf("margin", 0, SIDE), marginRight: partOf("margin", 1, SIDE), marginBottom: partOf("margin", 2, SIDE), marginLeft: partOf("margin", 3, SIDE),
  rowGap: partOf("gap", 0, SIDE), columnGap: partOf("gap", 1, SIDE),
  border: allBorders,
  borderTop: oneBorder("borderTop"), borderRight: oneBorder("borderRight"), borderBottom: oneBorder("borderBottom"), borderLeft: oneBorder("borderLeft"),
  borderTopLeftRadius: partOf("borderRadius", 0, CORNER), borderTopRightRadius: partOf("borderRadius", 1, CORNER),
  borderBottomRightRadius: partOf("borderRadius", 2, CORNER), borderBottomLeftRadius: partOf("borderRadius", 3, CORNER),
  backgroundColor,
  backgroundImage,
}));
