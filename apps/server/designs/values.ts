import { DESIGN_PROPERTIES, type DESIGN_VALUE_KINDS, type DesignProperty, type DesignValueKind } from "../../../packages/shared/design/properties.ts";
import { backgroundIn, backgroundText, positionIn } from "../../../packages/shared/design-drawing/css/background.ts";
import { borderIn, borderText, shadowsIn, shadowsText } from "../../../packages/shared/design-drawing/css/border.ts";
import { cssColor } from "../../../packages/shared/design-drawing/css/color.ts";
import { blurIn } from "../../../packages/shared/design-drawing/css/filter.ts";
import { gridSpanIn, gridSpanText, tracksIn, tracksText } from "../../../packages/shared/design-drawing/css/grid.ts";
import { all, lengthIn, lengthsIn, lengthsText, lengthText, numberIn, pixelsIn, split, type LengthRules } from "../../../packages/shared/design-drawing/css/lengths.ts";
import { transformIn, transformText } from "../../../packages/shared/design-drawing/css/transform.ts";
import { layerOf } from "../../../packages/shared/design-drawing/files.ts";
import { iconNamed } from "./icons.ts";
import { withNumbersApart } from "./svg-path.ts";
import { firstKnownFamily } from "./web-fonts.ts";

export type Stored = string | number;

const UNSET = Symbol("as if it were not there");
type Reader = (text: string) => Stored | typeof UNSET | null;

const MOST = 1_000_000;

const written = <Parsed>(read: (text: string) => Parsed | null, write: (parsed: Parsed) => Stored) => (text: string): Stored | null => {
  const parsed = read(text);
  return parsed === null ? null : write(parsed);
};
const only = <Parsed>(read: (text: string) => Parsed[] | null, fits: (item: Parsed) => boolean) => (text: string) => {
  const items = read(text);
  return items?.every(fits) ? items : null;
};
const within = (least: number, most: number) => (text: string): number | null => {
  const number = numberIn(text);
  return number !== null && number >= least && number <= most ? number : null;
};
const whole = (least: number, most: number) => (text: string) => (Number.isInteger(numberIn(text)) ? within(least, most)(text) : null);
const lengths = (most: number, rules: LengthRules) => written((text) => lengthsIn(text, most, rules), lengthsText);
const words = (same: Record<string, Stored | typeof UNSET>, read: Reader): Reader => (text) => (Object.hasOwn(same, text) ? same[text]! : read(text));
const orNone = (read: Reader) => words({ none: UNSET }, read);

function lineHeight(text: string): Stored | null {
  const times = text.endsWith("%") ? within(0, 999)(text.slice(0, -1)) : numberIn(text);
  if (times !== null) return text.endsWith("%") ? times / 100 : within(0, 9.99)(text);
  const pixels = pixelsIn(text);
  return pixels !== null && pixels >= 0 ? lengthText(pixels) : null;
}

function letterSpacing(text: string): Stored | null {
  const share = text.endsWith("em") ? numberIn(text.slice(0, -"em".length)) : null;
  return share === null ? pixelsIn(text) : `${share}em`;
}

function ratio(text: string): Stored | null {
  const parts = all(split(text, "/").map(within(1 / MOST, MOST)));
  if (!parts || parts.length > 2) return null;
  return parts.length === 2 ? parts.join(" / ") : parts[0]!;
}

const URL_CALL = /^url\(\s*(?:"([^"]+)"|'([^']+)'|([^"'()\s]+))\s*\)$/s;

function imageLayer(text: string): Stored | null {
  const [, ...addresses] = URL_CALL.exec(text) ?? [];
  const address = addresses.find(Boolean);
  return address ? layerOf(address) : null;
}

function coverage(text: string): Stored | null {
  const [across, down = "auto"] = lengthsIn(text, 2, { percent: true, auto: true }) ?? [];
  return across === undefined ? null : [across, down].map(lengthText).join(" ");
}

function viewBox(text: string): Stored | null {
  const numbers = all(text.split(/[\s,]+/).map(numberIn));
  return numbers?.length === 4 && numbers[2]! > 0 && numbers[3]! > 0 ? numbers.join(" ") : null;
}

const READERS: Record<keyof typeof DESIGN_VALUE_KINDS, Reader> = {
  size: (text) => lengthIn(text, { percent: true, auto: true }),
  limit: orNone((text) => lengthIn(text, { percent: true })),
  offset: (text) => lengthIn(text, { percent: true, auto: true, negative: true }),
  length: (text) => lengthIn(text) || null,
  lengths: lengths(4, { percent: true }),
  margins: lengths(4, { percent: true, auto: true, negative: true }),
  gaps: lengths(2, { percent: true }),
  corners: lengths(4, { percent: true }),
  number: within(0, MOST),
  share: within(0, 1),
  whole: whole(-MOST, MOST),
  count: whole(1, MOST),
  weight: words({ normal: 400, bold: 700 }, within(1, 1000)),
  ratio,
  tracks: written(tracksIn, tracksText),
  autoTracks: written(only(tracksIn, (track) => !("count" in track)), tracksText),
  span: written(gridSpanIn, gridSpanText),
  color: cssColor,
  background: orNone(written(backgroundIn, backgroundText)),
  border: words({ none: UNSET, 0: UNSET }, written(borderIn, borderText)),
  shadows: orNone(written(shadowsIn, shadowsText)),
  textShadows: orNone(written(only(shadowsIn, ({ inset, spread }) => !inset && !spread), shadowsText)),
  blur: orNone(written(blurIn, (pixels) => `blur(${lengthText(pixels)})`)),
  transform: orNone(written(transformIn, transformText)),
  lineHeight: words({ normal: UNSET }, lineHeight),
  spacing: words({ normal: 0 }, letterSpacing),
  font: firstKnownFamily,
  image: (text) => (text && !URL_CALL.test(text) ? text : null),
  imageLayer,
  spot: written(positionIn, (at) => at.map(lengthText).join(" ")),
  coverage: words({ cover: "cover", contain: "contain" }, coverage),
  icon: (text) => iconNamed(text)?.name ?? null,
  outline: withNumbersApart,
  viewBox,
  paint: words({ none: "none" }, cssColor),
};

const SAME_WORDS = new Map([["start", ["flex-start", "left"]], ["end", ["flex-end", "right"]], ["dense", ["row dense"]]]);

/** The value as it is stored, `undefined` where CSS has a word for not setting it, and `null` when a Design doesn't support it. */
export function stored(property: DesignProperty, value: unknown): Stored | undefined | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim(), kind: DesignValueKind = DESIGN_PROPERTIES[property];
  if (typeof kind !== "string") return kind.find((word) => word === text || SAME_WORDS.get(text)?.includes(word)) ?? null;
  const read = READERS[kind](text);
  return read === UNSET ? undefined : read;
}
