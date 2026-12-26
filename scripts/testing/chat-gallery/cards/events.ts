import type { Source } from "../../../../packages/shared/cards/card";
import type { EventCategory, EventListing, EventsCard } from "../../../../packages/shared/cards/events";

const readAt = Date.UTC(2026, 11, 26, 0, 40);
const AGENDA = "https://www.agendalx.pt/";
const agenda = (page: string): Source => ({ name: "Agenda Cultural de Lisboa", url: `${AGENDA}events/event/${page}/`, readAt });

interface Listed { name: string; page: string; picture?: string; category?: EventCategory; date?: string; endDate?: string; time?: string; venue?: string; note?: string; euros?: number; soldBy?: Source; url?: string }

const card = (listed: Listed[]): EventsCard => ({
  kind: "events", v: 1, sentAt: readAt,
  events: listed.map(({ name, page, picture, category, date, endDate, time, venue, note, euros, soldBy, url }, index): EventListing => ({
    id: String(index), name, url: url ?? `${AGENDA}events/event/${page}/`,
    ...(picture ? { photo: picture.startsWith("https:") ? picture : `${AGENDA}content/uploads/${picture}` } : {}),
    ...(category ? { category } : {}), ...(date ? { date } : {}), ...(endDate ? { endDate } : {}), ...(time ? { time } : {}), ...(venue ? { venue } : {}), ...(note ? { note } : {}),
    ...(euros === undefined ? {} : { price: { amount: euros, currency: "EUR", source: soldBy ?? agenda(page) } }),
  })),
});

const VENUS: Listed = { name: "Vénus - Valentino Garavani pelo olhar de Joana Vasconcelos", page: "venus-valentino-garavani-pelo-olhar-de-joana-vasconcelos", picture: "2026/07/Valkyrie-Venus-at-PM23-%C2%A9-2026-FVG-Services-%C2%A9-2026-Soqquadro-1-scaled.jpg", date: "2026-10-02", endDate: "2027-02-22", venue: "MAAT - Museu de Arte, Arquitetura e Tecnologia" };
const BRICKS: Listed = { name: "A Maior Exposição de Modelos Feitos com Peças de LEGO® da Europa", page: "a-maior-exposicao-de-modelos-feitos-com-pecas-de-lego-da-europa", picture: "2026/07/Exposicao-4.jpg", date: "2026-07-25", endDate: "2027-01-10", venue: "Cordoaria Nacional" };
const JEWELS: Listed = { name: "Coexistências – A Joalharia e a Beleza do Mundo", page: "coexistencias-a-joalharia-e-a-beleza-do-mundo", picture: "2026/09/tree_necklace_forest.jpg", date: "2026-09-25", endDate: "2027-02-28", venue: "MUDE - Museu do Design" };
const EQUUS: Listed = { name: "Júlio Pomar: Equus", page: "julio-pomar-equus", picture: "2026/08/juliopomar-470486.png__1920x580_q85_crop_subsampling-2_upscale.jpg", date: "2026-09-18", endDate: "2026-12-27", venue: "Panteão Nacional" };
const VARIEDADES: Listed = { name: "Um Lugar Chamado Variedades", page: "um-lugar-chamado-variedades", picture: "2026/09/EstelleValente-4036-scaled.jpg", date: "2026-07-08", endDate: "2027-08-15", venue: "Teatro Variedades" };
const EXHIBITIONS = [VENUS, BRICKS, JEWELS, EQUUS, VARIEDADES];

const ARGEL: Listed = { name: "Luca Argel e Jhon Douglas", page: "luca-argel-e-jhon-douglas", picture: "2026/12/jhon-douglas-e-luca-argel.png", category: "music", date: "2026-12-26", time: "21:30", venue: "Casa Capitão", euros: 16.5 };
const TIGERMAN: Listed = { name: "The Legendary Tigerman", page: "the-legendary-tigerman-13", picture: "2026/11/tigerman.jpg", category: "music", date: "2026-12-25", endDate: "2026-12-26", venue: "Galeria Zé dos Bois", euros: 18 };
const SOLIDARITY: Listed = { name: "Concerto Solidário", page: "concerto-solidario-5", picture: "2026/12/Imagem1-1.png", category: "music", date: "2026-12-30", time: "18:00", venue: "Museu de Artes Decorativas Portuguesas da Fundação Ricardo do Espírito Santo Silva", euros: 5 };
const NEW_YEARS_EVE: Listed = { name: "Viva 2007!", page: "viva-2007", picture: "2026/01/mizzy-miles.png", category: "music", date: "2026-12-31", time: "21:30", venue: "Praça do Comércio", euros: 0 };
const NEW_YEAR: Listed = { name: "Concerto de Ano Novo", page: "concerto-de-ano-novo-16", picture: "2026/12/oml-ano-novo.jpg", category: "music", date: "2027-01-01", time: "11:00", venue: "Centro Cultural de Belém", euros: 20 };
const LA_CIGALE: Listed = {
  name: "Pi Ja Ma en concert à La Cigale", page: "", url: "https://www.paris.fr/evenements/pi-ja-ma-en-concert-a-la-cigale-115303", picture: "https://cdn.paris.fr/qfapv4/2026/07/01/huge-e86afb9a0872de29b7a45f083469d32c.jpg",
  category: "music", date: "2027-01-26", venue: "La Cigale", euros: 25, soldBy: { name: "Weezevent", url: "https://my.weezevent.com/pi-ja-ma-1", readAt },
};
const CONCERTS = [ARGEL, TIGERMAN, SOLIDARITY, NEW_YEARS_EVE, NEW_YEAR, LA_CIGALE];

const film = (listed: Listed): Listed => ({ ...listed, category: "film" });
const FILMS = [
  film({ name: "Sozinho em casa", page: "sozinho-em-casa", picture: "2026/12/home_alone.jpg", date: "2026-12-30", time: "10:00", venue: "Cinemateca Portuguesa", euros: 3.2 }),
  film({ name: "Raposa manhosa e outras histórias", page: "raposa-manhosa-e-outras-historias-v-p", picture: "2026/12/TT5851904_STL_A-1920x1200-1-scaled.jpg", date: "2026-12-27", time: "11:00", venue: "Turim" }),
  film({ name: "Ciclo Ingrid Bergman", page: "ciclo-ingrid-bergman", picture: "2026/12/tagv.pt-stromboli-stromboli-04.jpg", date: "2026-12-18", endDate: "2027-01-12", venue: "Cinema Nimas", euros: 5 }),
  film({ name: "Luzes na Caverna XVII", page: "luzes-na-caverna-xvii", picture: "2026/12/black-narcissus-banner-scaled.png", date: "2026-12-30", time: "19:30", venue: "Prosa - Plataforma Cultural", euros: 0 }),
];

export const events: EventsCard[] = [
  card(EXHIBITIONS),
  card(CONCERTS),
  card([NEW_YEAR]),
  card([TIGERMAN, ARGEL]),
  card(FILMS),
  card([{ ...ARGEL, picture: "2026/12/no-such-picture.png" }, { ...SOLIDARITY, picture: undefined }, { ...EQUUS, picture: undefined, category: "stage" }, { ...FILMS[0]!, picture: undefined }]),
  card([{ name: "Hiroshi Shimizu, a luz do movimento", page: "hiroshi-shimizu-a-luz-do-movimento", picture: "2026/11/images-1.jpg" }, { ...FILMS[1]!, picture: undefined }].map(film)),
];
