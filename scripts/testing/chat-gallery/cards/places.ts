import type { Source } from "../../../../packages/shared/cards/card";
import type { Place, PlaceCategory, PlacesCard } from "../../../../packages/shared/cards/places";
import { readOpeningHours } from "../../../../packages/shared/cards/places-hours";

const readAt = Date.UTC(2026, 11, 25, 22, 50);
const COMMONS = "https://thumb.wikimedia.org/wikipedia/commons/thumb/";

interface Found {
  name: string; address?: string; at?: [lat: number, lon: number]; category?: PlaceCategory; label?: string; url?: string; phone?: string;
  photo?: [file: string, author: string, licence: string] | string; hours?: [words: string, osm: string]; rating?: [value: number, count: number, source: Source]; level?: number;
}

const openMap = (page: string): Source => ({ name: "OpenStreetMap", url: `https://www.openstreetmap.org/${page}`, readAt });
const mangrove = (subject: string): Source => ({ name: "Mangrove", url: `https://mangrove.reviews/search?sub=${encodeURIComponent(subject)}`, readAt });
const guide: Source = { name: "example.com", url: "https://guide.example.com/harbour-cafes", readAt };

function photoOf(photo: NonNullable<Found["photo"]>): Place["photo"] {
  if (typeof photo === "string") return { url: photo };
  const [file, author, licence] = photo;
  const name = file.split("/").at(-1)!;
  return { url: `${COMMONS}${file}/500px-${name}`, credit: { author, licence, page: `https://commons.wikimedia.org/wiki/File:${name}` } };
}

const card = (found: Found[], more: Partial<PlacesCard> = {}): PlacesCard => ({
  kind: "places", v: 1, sentAt: readAt, timeZone: "Europe/Lisbon", ...more,
  places: found.map(({ name, address, at, category, label, url, phone, photo, hours, rating, level }, index): Place => ({
    id: String(index), name,
    ...(address ? { address } : {}), ...(at ? { position: { lat: at[0], lon: at[1] } } : {}), ...(category ? { category } : {}), ...(label ? { label } : {}), ...(url ? { url } : {}), ...(phone ? { phone } : {}),
    ...(photo ? { photo: photoOf(photo) } : {}),
    ...(hours ? { hours: { ...readOpeningHours(hours[0])!, source: openMap(hours[1]) } } : {}),
    ...(rating ? { rating: { value: rating[0], count: rating[1], source: rating[2] } } : {}),
    ...(level === undefined ? {} : { priceLevel: { level, source: guide } }),
  })),
});

const CASTLE: Found = { name: "Castelo de São Jorge", address: "Rua de Santa Cruz do Castelo", at: [38.7139, -9.1335], category: "landmark", url: "https://www.castelodesaojorge.pt/", phone: "+351 218 800 620", photo: ["3/37/Castelo_Sao_Jorge_Lisboa_1.JPG", "Wikimedia Commons", "CC BY-SA 2.0"], hours: ["Mo-Su 09:00-21:00", "way/1382432568"] };
const FADO_MUSEUM: Found = { name: "Museu do Fado", address: "Largo do Chafariz de Dentro 1", at: [38.7110374, -9.1277093], category: "museum", url: "https://www.museudofado.pt/", phone: "+351 218 823 470", photo: ["d/d0/Museu_do_Fado_Lisbon_Portugal_01.png", "pt:Usuário:nemracc", "CC BY-SA 3.0"], hours: ["Tu-Su 10:00-18:00; Jan 1,May 1,Dec 25 off", "way/1101604733"] };
const SANTA_LUZIA: Found = { name: "Miradouro de Santa Luzia", address: "Largo de Santa Luzia", at: [38.7117382, -9.1301295], category: "landmark", url: "https://www.visitlisboa.com/pt-pt/locais/miradouro-de-santa-luzia", photo: ["b/b3/MiradouroSantaLuzia.JPG", "Wikimedia Commons", "Public domain"] };
const PANTHEON: Found = { name: "Panteão Nacional", address: "Campo de Santa Clara", at: [38.714978, -9.1246825], category: "landmark", url: "https://www.panteaonacional.gov.pt/", photo: ["3/33/Exterior_of_Igreja_de_Santa_Engr%C3%A1cia_70.jpg", "Kent Wang", "CC BY 4.0"], hours: ["Tu-Su 10:00-18:00", "way/9253917"] };
const CATHEDRAL: Found = { name: "Sé de Lisboa", address: "Largo da Sé", at: [38.7098189, -9.1325856], category: "landmark", photo: ["5/54/West_facade_of_Lisbon_Cathedral_%28retouched%29.jpg", "Diego Delso", "CC BY-SA 4.0"], hours: ["Mo-Sa 09:30-19:00", "relation/19372558"] };
const ROMAN_THEATRE: Found = { name: "Museu do Teatro Romano", address: "Rua de São Mamede 3A", at: [38.7105167, -9.1323876], category: "museum", url: "https://museudelisboa.pt/pt/about/venues/teatro-romano/", photo: ["b/b8/Lisboa_-_Ru%C3%ADnas_do_Teatro_Romano.jpg", "Concierge.2C", "CC BY-SA 3.0"], hours: ["Tu-Su 10:00-18:00; Jan 1,May 1,Dec 25 off", "relation/11699003"] };
const PORTAS_DO_SOL: Found = { name: "Miradouro das Portas do Sol", address: "Largo Portas do Sol", at: [38.7123462, -9.1303665], category: "landmark" };
const SIGHTS = [CASTLE, FADO_MUSEUM, SANTA_LUZIA, PANTHEON, CATHEDRAL, ROMAN_THEATRE, PORTAS_DO_SOL];

const CAMPONEZA: Found = { name: "Leitaria A Camponeza", address: "Rua dos Sapateiros 155", at: [38.7118, -9.1383], category: "food", label: "Regional", photo: ["8/8c/Leitaria_A_Camponeza_01.jpg", "DiogoBaptista", "CC0"], hours: ["Mo-Su 19:00-23:00", "node/2620368934"] };
const BEER_MUSEUM: Found = { name: "Museu da Cerveja", address: "Praça do Comércio", at: [38.7083819, -9.1356141], category: "food", url: "https://www.museudacerveja.pt/", photo: ["1/1a/01_Museu_da_Cerveja.jpg", "Luísa Paulos", "CC BY-SA 4.0"], hours: ["Mo-Su 10:00-24:00", "node/2503325885"] };
const FADO_CLUB: Found = { name: "Clube de Fado", address: "Rua de São João da Praça 86", at: [38.7096388, -9.1311988], category: "food", url: "https://clube-de-fado.com/", photo: ["a/a2/ClubedeFado.JPG", "69joehawkins", "CC BY-SA 3.0"], hours: ["Mo-Su 20:00-02:00", "node/1599340087"], rating: [4.4, 1, mangrove("geo:38.709634199999996,-9.1312043?q=Clube de Fado&u=30")] };
const PRESUNTOS: Found = { name: "Solar dos Presuntos", address: "Rua das Portas de Santo Antão 150", at: [38.7177436, -9.141728], category: "food", url: "https://www.solardospresuntos.com/", hours: ["Mo-Su 12:00-15:30,19:00-23:00", "node/1918975684"] };
const RAMIRO: Found = { name: "Cervejaria Ramiro", address: "Avenida Almirante Reis 1", at: [38.7201981, -9.1357063], category: "food", url: "https://www.cervejariaramiro.pt/", hours: ["Tu-Su 12:00-00:30", "node/2503432815"] };
const TABLES = [CAMPONEZA, BEER_MUSEUM, FADO_CLUB, PRESUNTOS, RAMIRO];

const RATED_CASTLE: Found = { ...CASTLE, rating: [5, 1, mangrove("geo:38.7139092,-9.1334762?q=Castelo de São Jorge&u=30")] };
const SAO_VICENTE: Found = { name: "Igreja e Mosteiro de São Vicente de Fora, Panteão Real da Dinastia de Bragança", address: "Largo de São Vicente", at: [38.7149, -9.1277], category: "landmark" };

const cafe = (name: string, address: string, more: Partial<Found> = {}): Found => ({ name, address, category: "cafe", hours: ["Mo-Su 07:00-19:00", "node/1"], rating: [4.5, 212, guide], level: 2, ...more });
const CAFES = [cafe("Lantern Coffee", "17 Quay Street"), cafe("The Slow Cup", "24 Quay Street"), cafe("Harbour Museum Café", "31 Quay Street", { category: "museum" }), cafe("Quayside Roasters", "38 Quay Street", { level: 0 }), cafe("Saltwater Bakery", "45 Quay Street", { category: "other", rating: undefined })];

export const places: PlacesCard[] = [
  card(SIGHTS),
  card(TABLES),
  card([RATED_CASTLE]),
  card([{ ...FADO_CLUB, photo: "https://upload.wikimedia.org/wikipedia/commons/no-such-photo.jpg" }, SAO_VICENTE, RATED_CASTLE]),
  card(TABLES.slice(0, 3), { list: true }),
  card(CAFES.slice(0, 3)),
  card([RATED_CASTLE], { list: true }),
  card(TABLES, { list: true }),
  card(CAFES),
  card(SIGHTS.map((sight) => ({ ...sight, address: "Lisbon" })), { list: true, timeZone: undefined }),
];
