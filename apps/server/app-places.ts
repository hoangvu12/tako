import { APP_PLACES, appPlace, parsePlaceUrl, pathInWords, placeUrl, type AppPlace, type PlaceLabel } from "../../packages/shared/app-places.ts";
import { PLACES_WITHOUT_LINK, type DoneIn } from "../../packages/shared/ways-in.ts";
import { serverLine } from "./server-lines.ts";

export interface PlaceReader { language: string | undefined; botName: string }

const MAX_FOUND = 4;
const EVERY_PLACE = /^\W*(?:all |every |the )*places\W*$/i;

const words = (place: AppPlace, path: readonly PlaceLabel[], { language, botName }: PlaceReader) =>
  pathInWords(place, path, (label, params) => serverLine(language, label, params), botName);

const steps = (place: AppPlace, { language }: PlaceReader) => place.steps.map((label) => serverLine(language, label)).join(" › ");

export function doneInWords(doneIn: DoneIn, reader: PlaceReader): string {
  if ("spot" in doneIn) return PLACES_WITHOUT_LINK[doneIn.spot];
  const place = appPlace(doneIn.place);
  const press = [steps(place, reader), doneIn.press].filter(Boolean).join(" › ");
  return `[${words(place, place.path, reader)}](${placeUrl(place.id)})${press ? `, then ${press}` : ""}`;
}

function describePlace(place: AppPlace, reader: PlaceReader): string {
  const more = place.target.kind === "bot" ? " For another bot, end the link with ?bot= and its id."
    : place.phonePath ? ` Phone app: ${words(place, place.phonePath, reader)}.` : " Not in the phone app.";
  return `Place: ${doneInWords({ place: place.id }, reader)}.${more}`;
}

export function findPlaces(search: string, reader: PlaceReader): string[] {
  if (EVERY_PLACE.test(search)) return APP_PLACES.map((place) => doneInWords({ place: place.id }, reader));
  const wanted = search.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2 || /[^\p{ASCII}]/u.test(word));
  const english: PlaceReader = { language: undefined, botName: "" };
  const scored = APP_PLACES.map((place) => {
    const text = [place.id, ...[english, { ...reader, botName: "" }].flatMap((one) => [words(place, place.path, one), steps(place, one)])].join(" ").toLowerCase();
    return { place, hits: wanted.filter((word) => text.includes(word)).length };
  });
  const best = Math.max(...scored.map(({ hits }) => hits));
  return best ? scored.filter(({ hits }) => hits === best).slice(0, MAX_FOUND).map(({ place }) => describePlace(place, reader)) : [];
}

const PLACE_LINK = /\[([^\]\n]+)\]\((duskbot:\/\/settings\/[^)\s]+)\)/gi;

export function placeLinksAsWords(text: string, reader: PlaceReader): string {
  return text.replace(PLACE_LINK, (_, written: string, url: string) => {
    const link = parsePlaceUrl(url);
    return link && !link.otherBotId ? words(link.place, link.place.path, reader) : written;
  });
}
