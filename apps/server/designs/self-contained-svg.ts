const LOCAL_REF = /^#[\w.:-]*$/;
const DOCTYPE_WITHOUT_DECLARATIONS = /<!DOCTYPE[^[>]*>/i;
const EMBEDDED_RASTER = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]*$/;

/** resvg reads the local file an image href names. */
export function selfContainedSvg(source: string): string | null {
  const text = source.replace(DOCTYPE_WITHOUT_DECLARATIONS, "");
  if (!/<svg[\s>]/i.test(text) || /<!(?:DOCTYPE|ENTITY)|@import/i.test(text)) return null;
  for (const match of text.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/gi)) {
    const ref = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!LOCAL_REF.test(ref) && !EMBEDDED_RASTER.test(ref)) return null;
  }
  for (const match of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
    if (!LOCAL_REF.test((match[1] ?? match[2] ?? match[3] ?? "").trim())) return null;
  }
  return text;
}
