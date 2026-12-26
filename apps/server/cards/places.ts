import { places, type Place, type PlaceCategory, type PlacesCard } from "../../../packages/shared/cards/places.ts";
import { readOpeningHours } from "../../../packages/shared/cards/places-hours.ts";
import { findPlace } from "../open-data/find-place.ts";
import { commonsPhotos, commonsFileByWikidataId } from "../open-data/free-photo.ts";
import { findNamedPlaces, type OsmTags } from "../open-data/osm-places.ts";
import { cardFilledByApp, type FillHelp } from "./maker.ts";

const CATEGORY_BY_TAG: [key: string, values: readonly string[] | "any", category: PlaceCategory][] = [
  ["amenity", ["restaurant", "fast_food", "food_court"], "food"],
  ["amenity", ["cafe", "ice_cream"], "cafe"],
  ["amenity", ["bar", "pub", "biergarten", "nightclub"], "bar"],
  ["tourism", ["museum"], "museum"],
  ["tourism", ["gallery", "artwork"], "arts"],
  ["amenity", ["theatre", "arts_centre"], "arts"],
  ["amenity", ["cinema", "casino"], "entertainment"],
  ["tourism", ["theme_park", "zoo", "aquarium"], "entertainment"],
  ["tourism", ["hotel", "hostel", "guest_house", "motel", "apartment"], "lodging"],
  ["leisure", ["park", "garden", "nature_reserve"], "park"],
  ["railway", ["station", "halt", "tram_stop"], "transit"],
  ["aeroway", ["aerodrome", "terminal"], "transit"],
  ["shop", "any", "shopping"],
  ["historic", "any", "landmark"],
  ["amenity", ["place_of_worship"], "landmark"],
  ["tourism", ["attraction", "viewpoint"], "landmark"],
];

const categoryOf = (tags: OsmTags): PlaceCategory | undefined =>
  CATEGORY_BY_TAG.find(([key, values]) => tags[key] !== undefined && (values === "any" || values.includes(tags[key])))?.[2];

function httpsPage(address: string | undefined): string | undefined {
  const url = address === undefined ? null : URL.parse(address);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
}

const streetOf = (tags: OsmTags): string | undefined => tags["addr:street"] && [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");

export async function fillPlaces(asked: PlacesCard, help: FillHelp): Promise<PlacesCard> {
  const around = asked.places.find(({ position }) => position)?.position ?? (await findPlace(help, asked.places[0]!.address!))?.position;
  const onMap = around ? await findNamedPlaces(help, asked.places, around) : [];
  const tagsOf = (index: number): OsmTags => onMap[index]?.tags ?? {};
  const pictures = await commonsFileByWikidataId(help, asked.places.flatMap(({ photo }, index) => photo || !tagsOf(index).wikidata ? [] : [tagsOf(index).wikidata!]));
  const files = asked.places.map(({ photo }, index) => {
    const { wikimedia_commons: onCommons, wikidata } = tagsOf(index);
    return photo ? undefined : onCommons?.startsWith("File:") ? onCommons.slice(5) : wikidata && pictures.get(wikidata);
  });
  const photos = await commonsPhotos(help, files.flatMap((file) => file ? [file] : []));
  const filled = asked.places.map((place, index): Place => {
    const { page, position: mapped } = onMap[index] ?? {};
    const tags = tagsOf(index);
    const position = place.position ?? mapped;
    const hours = place.hours ? undefined : readOpeningHours(tags.opening_hours ?? "");
    const photo = files[index] ? photos.get(files[index]) : undefined;
    const address = place.address ?? streetOf(tags);
    const category = place.category ?? categoryOf(tags);
    const url = place.url ?? httpsPage(tags.website ?? tags["contact:website"]);
    const phone = place.phone ?? tags.phone ?? tags["contact:phone"];
    return {
      ...place,
      ...(position ? { position } : {}), ...(address ? { address } : {}), ...(category ? { category } : {}), ...(url ? { url } : {}), ...(phone ? { phone: phone.slice(0, 40) } : {}),
      ...(photo ? { photo } : {}),
      ...(hours && page ? { hours: { ...hours, source: { name: "OpenStreetMap", url: page, readAt: asked.sentAt } } } : {}),
    };
  });
  return { ...asked, places: [...filled.filter(({ photo }) => photo), ...filled.filter(({ photo }) => !photo)] };
}

export const placesMaker = cardFilledByApp(places, fillPlaces);
