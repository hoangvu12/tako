export type Numbers = ArrayLike<number> & Iterable<number>;
export type Color = Numbers;
export type Attributes = Readonly<Record<string, string | number | undefined>>;

const short = (value: number): string => String(Number(value.toFixed(3)));
const joined = (...values: number[]) => values.map(short).join(" ");
const exact = (value: number): string => String(Number(value.toFixed(6)));

export function tag(name: string, attributes: Attributes, inside?: string): string {
  const start = `<${name}${Object.entries(attributes).filter(([, value]) => value !== undefined).map(([key, value]) => ` ${key}="${typeof value === "number" ? short(value) : value}"`).join("")}`;
  return inside === undefined ? `${start}/>` : `${start}>${inside}</${name}>`;
}

export const see = (opacity: number): number | undefined => (opacity < 1 ? opacity : undefined);
export const hex = ([red, green, blue]: Color): string => `#${[red, green, blue].map((channel) => Math.round(channel! * 255).toString(16).padStart(2, "0")).join("")}`;
export const filledWith = (color: Color): Attributes => ({ fill: hex(color), "fill-opacity": see(color[3]!) });

export const matrixText = (matrix: readonly number[]): string => `matrix(${[0, 3, 1, 4, 2, 5].map((at) => exact(matrix[at]!)).join(" ")})`;
export const withShortNumbers = (outline: string): string => outline.replace(/-?\d*\.\d+(?:e-?\d+)?/g, (number) => short(Number(number)));

export function boxOutline(box: Numbers): string {
  const [left, top, right, bottom, topLeftX = 0, topLeftY = 0, topRightX = 0, topRightY = 0, bottomRightX = 0, bottomRightY = 0, bottomLeftX = 0, bottomLeftY = 0] = Array.from(box) as [number, number, number, number];
  const turn = (across: number, down: number) => (across && down ? `a${joined(Math.abs(across), Math.abs(down))} 0 0 1 ${joined(across, down)}` : "");
  return [
    `M${joined(left + topLeftX, top)}H${short(right - topRightX)}`, turn(topRightX, topRightY), `V${short(bottom - bottomRightY)}`, turn(-bottomRightX, bottomRightY),
    `H${short(left + bottomLeftX)}`, turn(-bottomLeftX, -bottomLeftY), `V${short(top + topLeftY)}`, turn(topLeftX, -topLeftY), "Z",
  ].join("");
}

export function boxTag(box: Numbers, attributes: Attributes): string {
  const [left, top, right, bottom, ...corners] = Array.from(box) as [number, number, number, number, ...number[]];
  const [rx, ry] = corners;
  if (corners.some((radius, at) => radius !== corners[at % 2])) return tag("path", { d: boxOutline(box), ...attributes });
  return tag("rect", { x: left || undefined, y: top || undefined, width: right - left, height: bottom - top, rx: rx || undefined, ry: ry === rx ? undefined : ry, ...attributes });
}

const STEPS_BETWEEN = 8;

function mixed(one: Color, other: Color, share: number): Color {
  const [before, after] = [one[3]! * (1 - share), other[3]! * share], alpha = before + after;
  if (!alpha) return [...Array.from(one[3] ? one : other).slice(0, 3), 0];
  return [...[0, 1, 2].map((channel) => (one[channel]! * before + other[channel]! * after) / alpha), alpha];
}

/** SVG mixes colours without counting their opacity in, so a gradient to `transparent` would turn grey on the way. */
export function stops(colors: readonly Color[], places: readonly number[]): string {
  const written = colors.slice(1).flatMap((to, nth) => {
    const from = colors[nth]!, steps = from[3] === to[3] || !from[3] || !to[3] || hex(from) === hex(to) ? 1 : STEPS_BETWEEN;
    return Array.from({ length: steps + 1 }, (_, step) => {
      const share = step / steps, color = mixed(from, to, share);
      return tag("stop", { offset: places[nth]! + (places[nth + 1]! - places[nth]!) * share, "stop-color": hex(color), "stop-opacity": see(color[3]!) });
    });
  });
  return written.filter((stop, at) => stop !== written[at - 1]).join("");
}
