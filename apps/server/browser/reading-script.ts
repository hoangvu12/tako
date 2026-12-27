const READS: ReadonlySet<string> = new Set(["querySelector", "querySelectorAll", "getElementById", "getElementsByTagName", "getElementsByClassName", "getAttribute", "hasAttribute", "getBoundingClientRect", "getComputedStyle", "closest", "matches",
  "stringify", "trim", "slice", "substring", "split", "join", "concat", "includes", "startsWith", "endsWith", "indexOf", "toLowerCase", "toUpperCase", "at", "flat", "reverse", "keys", "entries", "values", "max", "min", "round", "Number", "String", "Boolean", "parseInt", "parseFloat",
  "return", "if", "for", "while", "typeof", "of", "in"]);

const OWN_FUNCTION = String.raw`(?:\([\w$\s,[\]{}]*\)|[\w$]+)\s*=>`;
const TEXT = String.raw`(?:"[^"\n]*"|'[^'\n]*')`;
const READS_WHEN_GIVEN: ReadonlyMap<string, RegExp> = new Map([
  ...["map", "find", "some", "every", "flatMap", "forEach"].map((name) => [name, new RegExp(String.raw`^\s*${OWN_FUNCTION}`, "u")] as const),
  ["filter", new RegExp(String.raw`^\s*(?:${OWN_FUNCTION}|Boolean\s*\))`, "u")],
  ["sort", new RegExp(String.raw`^\s*(?:${OWN_FUNCTION}|\))`, "u")],
  ["replace", new RegExp(String.raw`^\s*(?:/(?:[^/\\\n]|\\.)+/\w*|${TEXT})\s*,\s*${TEXT}\s*\)`, "u")],
  ["from", new RegExp(String.raw`^\s*[\w$.]+(?:\([^()]*\))?\s*(?:\)|,\s*${OWN_FUNCTION})`, "u")],
]);

const TEXT_WITHOUT_CODE = /"[\w\s=[\]#.>:,*^$~|-]*"|'[\w\s=[\]#.>:,*^$~|-]*'/gu;
const DECLARES = /\b(?:const|let|var)\s+(?:[\w$]+|[[{][\w$,\s]+[\]}])\s*=(?![=>])/gu;
const COMPARES_OR_MAKES_A_FUNCTION = /[=!]==?|[<>]=|=>/gu;
const DOES_MORE = /=|\+\+|--|\b(?:new|delete|await|async|import|class|function|get|set|valueOf|toString|toJSON|with)\b|[\w$)\]]\s*`|\\u/u;

function callReads(script: string, bracket: number): boolean {
  const before = script.slice(0, bracket).trimEnd(), called = /[\w$]+$/u.exec(before)?.[0];
  if (called === undefined) return !before || /[=(,;:?&|!{[+>]$/u.test(before);
  return READS.has(called) || (READS_WHEN_GIVEN.get(called)?.test(script.slice(bracket + 1)) ?? false);
}

export function onlyReads(script: string): boolean {
  const code = script.replace(TEXT_WITHOUT_CODE, "''").replace(DECLARES, " ").replace(COMPARES_OR_MAKES_A_FUNCTION, " ");
  return !DOES_MORE.test(code) && [...script.matchAll(/\(/gu)].every(({ index }) => callReads(script, index));
}
