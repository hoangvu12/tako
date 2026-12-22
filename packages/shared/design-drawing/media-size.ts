import type { AvailableSpace, Size, StylePropertyValues } from "taffy-layout/wasm";
import type { DesignNode } from "../design/design.ts";
import { sidesOf } from "./boxes.ts";
import { pixelsOf, ratioIn, type Length, type LengthOrAuto } from "./css/lengths.ts";
import type { Area, Four } from "./shapes.ts";
import type { DesignValues } from "./values.ts";

const SIZE_IN_NAME = /_(\d+)x(\d+)\.\w+$/;
const ICON_SIDE = 24;

export const imageSize = (file: string): { w: number; h: number } => {
  const [, w, h] = SIZE_IN_NAME.exec(file)!;
  return { w: Number(w), h: Number(h) };
};

export function viewOf(viewBox: string): Area {
  const [x, y, w, h] = viewBox.split(" ").map(Number) as [number, number, number, number];
  return { x, y, w, h };
}

function ownSize(node: DesignNode): { w: number; h: number } | null {
  const { src, viewBox } = node as DesignValues;
  if (node.type === "icon") return { w: ICON_SIDE, h: ICON_SIDE };
  return src ? imageSize(src) : viewBox ? viewOf(viewBox) : null;
}

const isAuto = (length: LengthOrAuto = "auto") => length === "auto";

const ratioOf = ({ aspectRatio }: DesignValues, own: { w: number; h: number }) => (aspectRatio === undefined ? own.w / own.h : ratioIn(String(aspectRatio)));

const isStretched = ({ alignSelf }: DesignValues, { alignItems }: DesignValues, unsaid?: "stretch") => (alignSelf ?? alignItems ?? unsaid) === "stretch";

/** Only a row with a height gives an image a width when it stretches it. Other lines are as high as what is in them. */
function isAsHighAsItsLine(look: DesignValues, parent: DesignValues): boolean {
  const { display, flexDirection, flexWrap, height } = parent;
  const inARow = display !== "grid" && flexDirection !== "column" && look.position !== "absolute";
  return inARow && isAuto(look.height) && isStretched(look, parent, "stretch") && (isAuto(height) || flexWrap === "wrap");
}

/** taffy-layout 4.1.1 needs the ratio in a grid. Elsewhere it reads the height from it too early, before the image shrinks or stretches, and asks for the size without it. */
export function mediaStyle(node: DesignNode, parent: DesignValues): Partial<StylePropertyValues> {
  const own = ownSize(node), look = node as DesignValues;
  if (!own) return {};
  const hasWidth = !isAuto(look.width) || (look.justifySelf ?? parent.justifyItems) === "stretch", hasHeight = !isAuto(look.height) || isStretched(look, parent);
  const needsRatio = parent.display === "grid" && look.position !== "absolute" && !(hasWidth && hasHeight);
  return { itemIsReplaced: true, aspectRatio: needsRatio ? ratioOf(look, own) : undefined };
}

const between = (least: number, most: number, size: number) => Math.max(least, Math.min(most, size));
const inPixels = (length: Length | undefined, otherwise: number) => (typeof length === "number" ? length : otherwise);

/** In a column, taffy-layout has already taken the share of `maxWidth`. */
function mostWidth({ maxWidth = Infinity }: DesignValues, parent: DesignValues, available: Size<AvailableSpace>): number {
  if (typeof maxWidth === "number") return maxWidth;
  if (typeof available.width !== "number") return Infinity;
  if (parent.display === "grid") return pixelsOf(maxWidth, available.width);
  return parent.flexDirection === "column" ? available.width : Infinity;
}

/** The size inside the border, from sizes with it. A given ratio is one of the whole box, that of an image one of what is inside. */
export function measureMedia(node: DesignNode, parent: DesignValues, known: Size<number | undefined>, available: Size<AvailableSpace>): Size<number> {
  const own = ownSize(node)!, look = node as DesignValues, ratio = ratioOf(look, own);
  const [top, right, bottom, left] = sidesOf(look).map((side) => side?.width ?? 0) as Four;
  const across = left + right, down = top + bottom;
  const around = look.aspectRatio === undefined ? { across, down } : { across: 0, down: 0 };
  const widthFor = (height: number) => (height - around.down) * ratio + around.across, heightFor = (width: number) => (width - around.across) / ratio + around.down;

  const fitWidth = (width: number) => between(inPixels(look.minWidth, 0), mostWidth(look, parent, available), width);
  const height = isAsHighAsItsLine(look, parent) ? undefined : known.height;
  const natural = heightFor(fitWidth(own.w + across));
  const isSqueezed = available.width === "min-content" && [look.width, look.maxWidth].some((length) => String(length).endsWith("%"));
  const width = known.width ?? (isSqueezed ? across : fitWidth(widthFor(height ?? between(inPixels(look.minHeight, 0), inPixels(look.maxHeight, Infinity), natural))));
  return { width: width - across, height: (known.height ?? heightFor(width)) - down };
}
