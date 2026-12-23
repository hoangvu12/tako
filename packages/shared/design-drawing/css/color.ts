const NAMED = new Map(`
aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000
blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00
chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b
darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b
darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a
darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1
darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff
firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700
goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4
indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00
lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3
lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa
lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32
linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3
mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc
mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead
navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6
palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9
peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f
royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d
silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f
steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 transparent 00000000 turquoise 40e0d0
violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32
`.trim().split(/\n/).flatMap((line) => line.match(/\S+ \S+/g)!).map((pair) => pair.split(" ") as [string, string]));

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/;
const CALL = /^([a-z]+)\(\s*([^\s,/()]+)[\s,]+([^\s,/()]+)[\s,]+([^\s,/()]+)(?:\s*[,/]\s*([^\s,/()]+))?\s*\)$/;
const AMOUNT = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg)?$/;

const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255).toString(16).padStart(2, "0");

type Channels = [number, number, number];

function fromHsl(hue: number, saturation: number, lightness: number): Channels {
  const [s, l] = [saturation / 100, lightness / 100];
  return [0, 8, 4].map((offset) => {
    const k = (((offset + hue / 30) % 12) + 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  }) as Channels;
}

const times = (rows: Channels[], [x, y, z]: Channels): Channels => rows.map(([a, b, c]) => a * x + b * y + c * z) as Channels;

const fromLinear = (light: Channels): Channels =>
  light.map((channel) => (channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055)) as Channels;

const OKLAB_TO_LMS: Channels[] = [[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.291485548]];
const LMS_TO_LINEAR: Channels[] = [[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]];
const XYZ_D50_TO_LINEAR: Channels[] = [[3.1341359570, -1.6173863322, -0.4906619460], [-0.9787955029, 1.9162545673, 0.0334427312], [0.0719553799, -0.2289768264, 1.4053860583]];
const WHITE_D50: Channels = [0.9642956764, 1, 0.8251046025];

const fromOklab = (...lab: Channels): Channels => fromLinear(times(LMS_TO_LINEAR, times(OKLAB_TO_LMS, lab).map((cone) => cone ** 3) as Channels));

function fromLab(lightness: number, a: number, b: number): Channels {
  const y = (lightness + 16) / 116;
  const xyz = [y + a / 500, y, y - b / 200].map((f, at) => (f > 6 / 29 ? f ** 3 : (116 * f - 16) * 27 / 24389) * WHITE_D50[at]!);
  return fromLinear(times(XYZ_D50_TO_LINEAR, xyz as Channels));
}

const byHue = (from: (...lab: Channels) => Channels) => (lightness: number, chroma: number, hue: number): Channels =>
  from(lightness, chroma * Math.cos(hue * Math.PI / 180), chroma * Math.sin(hue * Math.PI / 180));

const SPACES = new Map<string, { full: Channels; toSrgb: (...channels: Channels) => Channels }>([
  ["rgb", { full: [255, 255, 255], toSrgb: (r, g, b) => [r / 255, g / 255, b / 255] }],
  ["hsl", { full: [360, 100, 100], toSrgb: fromHsl }],
  ["oklab", { full: [1, 0.4, 0.4], toSrgb: fromOklab }],
  ["oklch", { full: [1, 0.4, 360], toSrgb: byHue(fromOklab) }],
  ["lab", { full: [100, 125, 125], toSrgb: fromLab }],
  ["lch", { full: [100, 150, 360], toSrgb: byHue(fromLab) }],
  ["srgb", { full: [1, 1, 1], toSrgb: (...channels) => channels }],
]);

function amountIn(text: string, full: number): number {
  const [, number, unit] = AMOUNT.exec(text) ?? [];
  return text === "none" ? 0 : Number(number) * (unit === "%" ? full / 100 : 1);
}

export function cssColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  const named = NAMED.get(color);
  if (named) return `#${named}`;
  if (HEX.test(color)) return color.length > 5 ? color : color.replace(/[0-9a-f]/g, "$&$&");
  const [, space, first, second, third, alpha = "1"] = CALL.exec(color.replace(/^(rgb|hsl)a\(/, "$1(").replace(/^color\(\s*srgb\s/, "srgb(")) ?? [];
  const { full, toSrgb } = SPACES.get(space ?? "") ?? {};
  if (!full || !toSrgb) return null;
  const channels = toSrgb(...[first!, second!, third!].map((text, at) => amountIn(text, full[at]!)) as Channels);
  const opacity = amountIn(alpha, 1);
  if ([...channels, opacity].some(Number.isNaN)) return null;
  return `#${channels.map(byte).join("")}${opacity < 1 ? byte(opacity) : ""}`;
}
