const LOCAL_REF = /^#[\w.:-]*$/;
// a picture carried inside the SVG itself: resvg decodes it in memory and opens nothing
const EMBEDDED_RASTER = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]*$/;

/** A site's SVG only if everything it points at is inside itself: resvg reads local files an href or url() names. */
export function selfContainedSvg(source: string): string | null {
  // a DOCTYPE that only names the SVG DTD declares nothing, so it goes; one with declarations in it is refused below
  const text = source.replace(/<!DOCTYPE[^[>]*>/i, "");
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
