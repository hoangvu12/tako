import { bot, next } from "./draft-samples.ts";
import type { GalleryScenario } from "./fixtures.ts";
import { JOB_OFFER_ICONS, type JobOffer } from "../../../packages/shared/check-in";

const card = (...offers: JobOffer[]) =>
  next({ kind: "options", card: { title: offers[0]!.title, subtitle: offers[0]!.reason, options: [], jobOffer: { offers } } });

const HOTEL: JobOffer = { id: "offer-1", state: "open", title: "Reply to the harbour hotel", reason: "They asked about your arrival time yesterday.", icon: "email" };
const FINE: JobOffer = { id: "offer-2", state: "open", title: "Pay the harbour parking fine", reason: "It goes up on Friday.", icon: "finance", action: "Pay it" };
const LONG: JobOffer = {
  id: "offer-1", state: "open", icon: "document", action: "Write the whole summary",
  title: "Write up what the launch review decided, with every date that moved and who owns each of the open points",
  reason: "Priya asked for it twice this week, and the notes are spread over three threads, two documents and the call recording from Tuesday.",
};
const BEFORE = () => [next({ role: "user", text: "Book me on the 2:10 to SF on Thursday." }), bot("Booked. It lands at 3:25 PM, and it's on your calendar."), bot("One thing I could take off your plate today:")];

export const JOB_OFFER_SCENARIOS: GalleryScenario[] = [
  { id: "job-offer", title: "A job the bot offers, with Skip and Start", messages: () => [...BEFORE(), card(HOTEL)] },
  { id: "job-offer-own-word", title: "The bot's own word on the main button", messages: () => [...BEFORE(), card({ ...FINE, id: "offer-1" })] },
  { id: "job-offer-two", title: "Two jobs in one card, with arrows to turn the page", messages: () => [...BEFORE(), card(HOTEL, FINE)] },
  { id: "job-offer-started", title: "A started job: the buttons give way to Started, and the bot answers", messages: () => [...BEFORE(), card({ ...HOTEL, state: "started" }), bot("I told the hotel you arrive around 4 PM on Thursday.")] },
  { id: "job-offer-skipped", title: "A skipped job: grey, and Start still there", messages: () => [...BEFORE(), card({ ...HOTEL, state: "skipped" })] },
  { id: "job-offer-not-started", title: "A started job the bot never began, open again", messages: () => [...BEFORE(), card({ ...HOTEL, notStarted: true })] },
  {
    id: "job-offer-kinds",
    title: "Every small picture, a site's own icon, and long words",
    messages: () => [
      bot("A few things I could do:"),
      ...JOB_OFFER_ICONS.map((icon) => card({ id: "offer-1", state: "open", title: `A ${icon} job`, reason: "Why it would help.", icon })),
      card({ id: "offer-1", state: "open", title: "A job of no known kind", reason: "It gets the lightbulb." }),
      card({ id: "offer-1", state: "open", title: "Renew the domain", reason: "It runs out next week.", siteUrl: "https://example.com/domains" }),
      card(LONG),
      card({ ...LONG, state: "skipped" }),
    ],
  },
];
