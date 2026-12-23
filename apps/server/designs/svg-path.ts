const NUMBERS_OF = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

const COMMAND = /[\s,]*([mlhvcsqtaz])/iy;
const NUMBER = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy;
const FLAG = /[\s,]*([01])/y;
const END = /[\s,]*$/y;

export function withNumbersApart(text: string): string | null {
  const parts: string[] = [];
  let at = 0;
  const read = (pattern: RegExp): string | null => {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match) at = pattern.lastIndex;
    return match && (match[1] ?? "");
  };

  while (read(END) === null) {
    const command = read(COMMAND);
    if (!command || (!parts.length && command.toLowerCase() !== "m")) return null;
    const kind = command.toLowerCase() as keyof typeof NUMBERS_OF;
    const count = parts.push(command);
    for (let next = NUMBERS_OF[kind] && read(NUMBER); next; next = read(NUMBER)) {
      parts.push(String(Number(next)));
      for (let i = 1; i < NUMBERS_OF[kind]; i++) {
        const number = read(kind === "a" && (i === 3 || i === 4) ? FLAG : NUMBER);
        if (number === null) return null;
        parts.push(String(Number(number)));
      }
    }
    if (NUMBERS_OF[kind] && parts.length === count) return null;
  }
  return parts.length ? parts.join(" ") : null;
}

const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
}

function coverHoleAt(cx: number, cy: number): string {
  return `M${cx} ${cy}h0.01`;
}

function rectangle(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  const corner = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
  return `M${x + rx} ${y}h${w - 2 * rx}${corner(rx, ry)}v${h - 2 * ry}${corner(-rx, ry)}h${2 * rx - w}${corner(-rx, -ry)}v${2 * ry - h}${corner(rx, -ry)}z`;
}

/** SVG reads the `m` that starts a path as `M`, but not one further on, where shapes are joined. */
const FROM_THE_CORNER = " M 0 0 ";

export function outlineOf(svg: string): string {
  const shapes = [...svg.matchAll(/<(path|circle|ellipse|rect)\b([^>]*)>/g)].map(([, tag, rest]) => {
    const own = attributes(rest!);
    const number = (name: string, without = 0) => Number(own[name] ?? without);
    switch (tag) {
      case "circle": return ellipse(number("cx"), number("cy"), number("r"), number("r")) + (own.fill === "currentColor" ? coverHoleAt(number("cx"), number("cy")) : "");
      case "ellipse": return ellipse(number("cx"), number("cy"), number("rx"), number("ry"));
      case "rect": return rectangle(number("x"), number("y"), number("width"), number("height"), number("rx", number("ry")), number("ry", number("rx")));
      default: return own.d!;
    }
  });
  return shapes.map((shape) => withNumbersApart(shape)!).join(FROM_THE_CORNER);
}
