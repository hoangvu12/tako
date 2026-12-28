export function parseFenceInfo(lang: string, meta: unknown): { lang: string; wrap: boolean } {
  const words = [...(lang ? [lang] : []), ...(typeof meta === "string" ? meta.split(/\s+/) : [])].filter(Boolean);
  const isWrap = (word: string) => word.toLowerCase() === "wrap";
  return { wrap: words.some(isWrap), lang: words.find((word) => !isWrap(word)) ?? "" };
}
