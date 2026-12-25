import { isRecord } from "../../../packages/shared/json.ts";
import type { PlacePhoto } from "../../../packages/shared/cards/places.ts";
import type { FillHelp } from "../cards/maker.ts";
import { getJson } from "./get.ts";

const WIKIDATA = "https://query.wikidata.org/sparql";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const WITHIN_MS = 2_500;
const PHOTO_WIDTH = 480;
const PHOTO_FILE = /\.(jpe?g|png|webp)$/iu;

/** For each Wikidata entry (like "Q243") that shows a picture, the name of that file on Wikimedia Commons. One request for
 * all of them: the service refuses a caller that asks entry by entry. */
export async function picturesOnWikidata(help: FillHelp, entries: readonly string[]): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const asked = [...new Set(entries)].filter((entry) => /^Q\d+$/u.test(entry));
  if (!asked.length) return files;
  const url = new URL(WIKIDATA);
  url.search = new URLSearchParams({ format: "json", query: `SELECT ?item ?image WHERE { VALUES ?item { ${asked.map((entry) => `wd:${entry}`).join(" ")} } ?item wdt:P18 ?image }` }).toString();
  const answer = await getJson(help, url, WITHIN_MS);
  for (const row of isRecord(answer) && isRecord(answer.results) && Array.isArray(answer.results.bindings) ? answer.results.bindings as unknown[] : []) {
    const [item, image] = isRecord(row) ? [row.item, row.image].map((cell) => isRecord(cell) && typeof cell.value === "string" ? cell.value : "") : [];
    const [entry, file] = [item?.split("/").at(-1), image?.split("/Special:FilePath/")[1]];
    if (entry && file && !files.has(entry)) files.set(entry, decodeURIComponent(file));
  }
  return files;
}

const plain = (html: string): string => html.replace(/<[^>]*>/gu, "").replace(/&amp;/gu, "&").replace(/&quot;/gu, '"').replace(/&#0?39;/gu, "'").replace(/&nbsp;/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 80);

const sameFile = (a: string, b: string): boolean => a.replaceAll("_", " ") === b.replaceAll("_", " ");

/** A photo address and its credit for each of these Wikimedia Commons file names, by the name asked for, in one request. */
export async function commonsPhotos(help: FillHelp, files: readonly string[]): Promise<Map<string, PlacePhoto>> {
  const photos = new Map<string, PlacePhoto>();
  const asked = [...new Set(files)].filter((file) => PHOTO_FILE.test(file));
  if (!asked.length) return photos;
  const url = new URL(COMMONS);
  url.search = new URLSearchParams({
    action: "query", titles: asked.map((file) => `File:${file}`).join("|"), prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: String(PHOTO_WIDTH),
    iiextmetadatafilter: "Artist|LicenseShortName", format: "json", formatversion: "2",
  }).toString();
  const answer = await getJson(help, url, WITHIN_MS);
  for (const page of isRecord(answer) && isRecord(answer.query) && Array.isArray(answer.query.pages) ? answer.query.pages as unknown[] : []) {
    const [info] = isRecord(page) && Array.isArray(page.imageinfo) ? page.imageinfo as unknown[] : [];
    if (!isRecord(page) || typeof page.title !== "string" || !isRecord(info) || typeof info.thumburl !== "string" || typeof info.descriptionurl !== "string") continue;
    const file = asked.find((one) => sameFile(`File:${one}`, page.title as string));
    const thumb = URL.parse(info.thumburl);
    if (!file || thumb?.protocol !== "https:") continue;
    thumb.search = "";
    const about = isRecord(info.extmetadata) ? info.extmetadata : {};
    const said = (key: string): string | undefined => { const one = about[key]; return isRecord(one) && typeof one.value === "string" ? plain(one.value) || undefined : undefined; };
    photos.set(file, { url: thumb.href, credit: { author: said("Artist") ?? "Wikimedia Commons", licence: said("LicenseShortName") ?? "", page: info.descriptionurl } });
  }
  return photos;
}
