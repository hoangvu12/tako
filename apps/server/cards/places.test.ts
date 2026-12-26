import { describe, expect, it } from "vite-plus/test";
import { places } from "../../../packages/shared/cards/places.ts";
import type { FillHelp } from "./maker.ts";
import { fillPlaces } from "./places.ts";

const NOW = Date.UTC(2026, 11, 25, 19, 56);

const SEARCH = { features: [{ geometry: { coordinates: [-9.1277, 38.711] }, properties: { name: "Largo do Chafariz de Dentro" } }] };
const MAP = { elements: [
  { type: "way", id: 1101604733, center: { lat: 38.7110374, lon: -9.1277093 }, tags: { name: "Museu do Fado", tourism: "museum", opening_hours: "Tu-Su 10:00-18:00; Dec 25 off", wikidata: "Q1103001", website: "https://www.museudofado.pt/", phone: "+351 218 823 470", "addr:street": "Largo do Chafariz de Dentro", "addr:housenumber": "1" } },
  { type: "node", id: 77, lat: 38.7111, lon: -9.1279, tags: { name: "Chafariz de Dentro (Museu do Fado)", highway: "bus_stop", public_transport: "platform" } },
  { type: "node", id: 1599340087, lat: 38.7096388, lon: -9.1311988, tags: { name: "Clube de Fado", amenity: "restaurant", opening_hours: "by appointment", website: "http://clube-de-fado.com/" } },
] };
const PICTURES = { results: { bindings: [{ item: { value: "http://www.wikidata.org/entity/Q1103001" }, image: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Museu%20do%20Fado%2001.png" } }] } };
const PHOTOS = { query: { pages: [{ title: "File:Museu do Fado 01.png", imageinfo: [{ thumburl: "https://thumb.wikimedia.org/commons/thumb/d/d0/Museu_do_Fado_01.png/500px-Museu_do_Fado_01.png?utm_source=x", descriptionurl: "https://commons.wikimedia.org/wiki/File:Museu_do_Fado_01.png", extmetadata: { Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:N">nemracc</a>' }, LicenseShortName: { value: "CC BY-SA 3.0" } } }] }] } };

const ANSWERS: Record<string, unknown> = { "photon.komoot.io": SEARCH, "overpass-api.de": MAP, "query.wikidata.org": PICTURES, "commons.wikimedia.org": PHOTOS };

function services(answers: Record<string, unknown>) {
  const asked: { host: string; query: string; client: string | undefined }[] = [];
  const help: FillHelp = {
    signal: new AbortController().signal,
    async get(url, { headers }) {
      asked.push({ host: url.hostname, query: [...url.searchParams].map(([name, value]) => `${name}=${value}`).join("&"), client: headers["user-agent"] });
      const answer = answers[url.hostname];
      return answer === undefined ? { ok: false, reason: "network" } : { ok: true, url, type: "application/json", body: Buffer.from(JSON.stringify(answer)) };
    },
  };
  return { asked, help };
}

const ASKED = places.parse({ time_zone: "Europe/Lisbon", places: [
  { name: "Clube de Fado", address: "Rua de São João da Praça 86, Lisbon" },
  { name: "Museu do Fado", address: "Largo do Chafariz de Dentro 1, Lisbon" },
] }, NOW);

describe("what the app adds to a places card", () => {
  it("adds position, kind, page, opening times and a credited free photo, and puts the place with a photo first", async () => {
    const { help } = services(ANSWERS);
    const { places: [museum, club] } = await fillPlaces(ASKED, help);
    expect(museum).toMatchObject({
      id: "1", name: "Museu do Fado", address: "Largo do Chafariz de Dentro 1, Lisbon", position: { lat: 38.7110374, lon: -9.1277093 }, category: "museum", url: "https://www.museudofado.pt/", phone: "+351 218 823 470",
      photo: { url: "https://thumb.wikimedia.org/commons/thumb/d/d0/Museu_do_Fado_01.png/500px-Museu_do_Fado_01.png", credit: { author: "nemracc", licence: "CC BY-SA 3.0", page: "https://commons.wikimedia.org/wiki/File:Museu_do_Fado_01.png" } },
      hours: { shutOn: ["12-25"], source: { name: "OpenStreetMap", url: "https://www.openstreetmap.org/way/1101604733", readAt: NOW } },
    });
    expect(club).toEqual({ id: "0", name: "Clube de Fado", address: "Rua de São João da Praça 86, Lisbon", position: { lat: 38.7096388, lon: -9.1311988 }, category: "food" });
  });

  it("asks each service once for the whole card, under a client name that names nobody", async () => {
    const { asked, help } = services(ANSWERS);
    await fillPlaces(ASKED, help);
    expect(asked.map(({ host }) => host)).toEqual(["photon.komoot.io", "overpass-api.de", "query.wikidata.org", "commons.wikimedia.org"]);
    expect(new Set(asked.map(({ client }) => client))).toEqual(new Set(["chat-cards/1.0"]));
    expect(asked[0]!.query).toContain("q=Rua de São João da Praça 86, Lisbon");
    expect(asked[1]!.query).toContain('nwr(around:25000,38.711,-9.1277)["name"~"Clube.*Fado|Museu.*Fado",i]');
    expect(asked[2]!.query).toContain("wd:Q1103001");
    expect(asked[3]!.query).toContain("titles=File:Museu do Fado 01.png");
  });

  it("looks for a place the bot positioned at that position, without searching for the area", async () => {
    const { asked, help } = services(ANSWERS);
    const card = await fillPlaces(places.parse({ places: [{ name: "Museu do Fado", position: { lat: 38.711, lon: -9.1277 } }] }, NOW), help);
    expect(asked[0]).toMatchObject({ host: "overpass-api.de" });
    expect(asked[0]!.query).toContain('nwr(around:300,38.711,-9.1277)["name"~"Museu.*Fado",i]');
    expect(card.places[0]).toMatchObject({ position: { lat: 38.711, lon: -9.1277 }, address: "Largo do Chafariz de Dentro 1", category: "museum" });
  });

  it("gives each of two branches with one name the phone and times of the branch at its own position", async () => {
    const branch = (id: number, lat: number, phone: string, hours: string) => ({ type: "node", id, lat, lon: -9.14, tags: { name: "Pingo Doce", shop: "supermarket", phone, opening_hours: hours } });
    const { help } = services({ ...ANSWERS, "overpass-api.de": { elements: [branch(1, 38.71, "+351 21 111 1111", "Mo-Su 08:00-21:00"), branch(2, 38.74, "+351 21 222 2222", "Mo-Su 09:00-22:00")] } });
    const card = await fillPlaces(places.parse({ places: [{ name: "Pingo Doce", position: { lat: 38.7401, lon: -9.14 } }, { name: "Pingo Doce", position: { lat: 38.7101, lon: -9.14 } }] }, NOW), help);
    expect(card.places).toMatchObject([
      { id: "0", phone: "+351 21 222 2222", hours: { week: expect.arrayContaining([[[540, 1_320]]]), source: { url: "https://www.openstreetmap.org/node/2" } } },
      { id: "1", phone: "+351 21 111 1111", hours: { source: { url: "https://www.openstreetmap.org/node/1" } } },
    ]);
  });

  it("leaves a positioned place as the bot gave it when the map only knows a namesake across town", async () => {
    const { help } = services({ ...ANSWERS, "overpass-api.de": { elements: [{ type: "node", id: 1, lat: 38.71, lon: -9.14, tags: { name: "Pingo Doce", shop: "supermarket", phone: "+351 21 111 1111" } }] } });
    const card = await fillPlaces(places.parse({ places: [{ name: "Pingo Doce", position: { lat: 38.71, lon: -9.14 } }, { name: "Pingo Doce", position: { lat: 38.76, lon: -9.14 } }] }, NOW), help);
    expect(card.places[0]!.phone).toBe("+351 21 111 1111");
    expect(card.places[1]!.phone).toBeUndefined();
  });

  it("keeps what the bot read over what the map says", async () => {
    const { help } = services(ANSWERS);
    const source = { name: "museudofado.pt", url: "https://www.museudofado.pt/visit" };
    const card = await fillPlaces(places.parse({ source, places: [{ name: "Museu do Fado", address: "Alfama, Lisbon", category: "arts", url: "https://www.museudofado.pt/visit", hours: "Mo-Su 10:00-17:00", photo: "https://www.museudofado.pt/front.jpg" }] }, NOW), help);
    expect(card.places[0]).toMatchObject({ address: "Alfama, Lisbon", category: "arts", url: "https://www.museudofado.pt/visit", photo: { url: "https://www.museudofado.pt/front.jpg" }, hours: { shutOn: [], source: { name: "museudofado.pt" } } });
  });

  it("returns the card as the bot gave it when every lookup fails", async () => {
    const { help } = services({});
    expect(await fillPlaces(ASKED, help)).toEqual(ASKED);
  });

  it("leaves a place off the map, and the others on it, when the map does not know its name", async () => {
    const { help } = services({ ...ANSWERS, "overpass-api.de": { elements: [MAP.elements[0]] } });
    const { places: [museum, club] } = await fillPlaces(ASKED, help);
    expect(museum!.position).toEqual({ lat: 38.7110374, lon: -9.1277093 });
    expect(club!.position).toBeUndefined();
  });
});
