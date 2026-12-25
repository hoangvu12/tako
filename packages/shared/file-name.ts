const FORBIDDEN = /[<>:"/\\|?*\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]) *\./i;
const MAX_BYTES = 180;

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The title as a file name Windows, macOS and Linux all accept. Letters of every script stay; `ending` is never cut. */
export function titledFileName(title: string, ending: string, untitled: string): string {
  const words = title.normalize("NFC").replace(FORBIDDEN, " ").replace(/\s+/g, " ").replace(/^[. ]+/, "");
  let room = MAX_BYTES - bytes(ending);
  let stem = "";
  for (const { segment } of new Intl.Segmenter().segment(words)) {
    room -= bytes(segment);
    if (room < 0) break;
    stem += segment;
  }
  const name = `${stem.replace(/[. ]+$/, "") || untitled}${ending}`;
  return WINDOWS_DEVICE.test(name) ? `_${name}` : name;
}
