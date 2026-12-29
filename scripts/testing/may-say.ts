const ESCAPE = /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|(\r\n|[\s\S]))/g;
const NOT_ALWAYS_AN_ESCAPE = /^(?:[ux1-9]|0(?=\d))/;
const NAMED: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0", "\n": "", "\r": "", "\r\n": "", "\u2028": "", "\u2029": "" };

function withoutEscapes(source: string): string | null {
  let isReadable = true;
  const text = source.replace(ESCAPE, (escape: string, braced: string | undefined, four: string | undefined, two: string | undefined, single: string | undefined, at: number) => {
    const code = parseInt(braced ?? four ?? two ?? "", 16);
    if (code > 0x10ffff || (single && NOT_ALWAYS_AN_ESCAPE.test(source.slice(at + 1, at + 3)))) isReadable = false;
    return single !== undefined ? NAMED[single] ?? single : isReadable ? String.fromCodePoint(code) : escape;
  });
  return isReadable ? text : null;
}

export function maySay(source: string, says: (text: string) => boolean): boolean {
  if (says(source)) return true;
  if (!source.includes("\\")) return false;
  const text = withoutEscapes(source);
  return text === null || says(text);
}
