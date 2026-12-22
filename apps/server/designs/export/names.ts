const MOST_LETTERS = 60;
const TAKEN_BY_WINDOWS = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

function plainName(name: string | undefined, otherwise: string, others: RegExp): string {
  const plain = (name ?? "").normalize("NFD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC").toLowerCase().replaceAll("đ", "d").replace(others, "-");
  const short = [...plain].slice(0, MOST_LETTERS).join("").replace(/^-+|-+$/g, "");
  if (!short) return otherwise;
  return TAKEN_BY_WINDOWS.test(short) ? `${otherwise}-${short}` : short;
}

export const fileName = (name: string | undefined, otherwise: string): string => plainName(name, otherwise, /[^\p{L}\p{N}\p{M}]+/gu);

export const webName = (name: string | undefined, otherwise: string): string => plainName(name, otherwise, /[^a-z\d]+/g);

export function createUniqueNames(): (name: string) => string {
  const taken = new Set<string>();
  return (name) => {
    let unique = name;
    for (let nth = 2; taken.has(unique); nth += 1) unique = `${name}-${nth}`;
    taken.add(unique);
    return unique;
  };
}
