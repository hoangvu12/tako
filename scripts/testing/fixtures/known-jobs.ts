import type { JobWords, KnownJob, KnownJobStep, KnownJobWay } from "../../../packages/shared/known-jobs";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const changing = (blank: string): JobWords => [{ blank }];

const START_A_GAME: KnownJobStep[] = [
  { do: "open" },
  { do: "press", kind: "image", nameless: { at: "top-right", rightOf: ["Library"] } },
  { do: "press", kind: "menuitem", name: ["Switch account"] },
  { do: "press", kind: "button", name: changing("account") },
  { do: "press", kind: "listitem", name: changing("game") },
  { do: "press", kind: "button", name: ["Play"] },
];

const START_A_GAME_ON_MAC: KnownJobStep[] = [
  { do: "open" },
  { do: "press", kind: "button", name: ["Accounts"] },
  { do: "choose", name: ["Account"], text: changing("account") },
  { do: "type", name: ["Search"], text: changing("game") },
  { do: "key", text: ["Return"] },
];

export const everyKindOfStep: KnownJobStep[] = [
  { do: "open", address: ["https://deskwell.example/"] },
  { do: "open", address: ["https://deskwell.example/tickets?owner=", { blank: "person" }] },
  { do: "wait", text: ["Ticket ", { blank: "number" }] },
  { do: "press", kind: "button", name: ["Close"], near: changing("customer") },
  { do: "press", kind: "button", nameless: { at: "top-middle", rightOf: ["Library"], leftOf: ["Help"] } },
  { do: "press", kind: "link", nameless: { leftOf: changing("customer") } },
  { do: "press", kind: "checkbox", nameless: { at: "middle-left", inRow: ["Rent"] } },
  { do: "press", kind: "image", nameless: { at: "middle-middle" } },
  { do: "press", nameless: {} },
  { do: "type", kind: "textbox", name: ["Hours"], readAfter: ["Time spent"] },
  { do: "type", kind: "textbox", nameless: { at: "middle-right", rightOf: ["Note"] }, text: changing("note") },
  { do: "type", kind: "textbox", name: ["Search"], text: [] },
  { do: "type", kind: "textbox", nameless: { at: "bottom-left" }, text: [] },
  { do: "choose", kind: "combobox", name: ["Status"], text: ["Solved"] },
  { do: "choose", kind: "combobox", nameless: { inRow: ["Team"] }, text: ["Billing"] },
  { do: "key", text: ["Enter"] },
  { do: "scroll", text: ["down"] },
  { do: "scroll", text: ["up"] },
  { do: "read", near: ["Total"] },
  { do: "read" },
  { do: "open", address: ["back"] },
  { do: "open", address: ["forward"] },
  { do: "open", address: ["reload"] },
];

interface Learned { id: string; title: string; where: string; at: number; firstTookMs: number; lastTookMs?: number }

const website = ({ at, ...job }: Learned, steps: KnownJobStep[]): KnownJob => {
  const isReadyForRoutines = job.lastTookMs !== undefined;
  return {
    ...job, on: "website", computers: ["Studio PC"], isReadyForRoutines, learnedAt: at, ...(isReadyForRoutines ? { usedAt: at } : {}), changes: [],
    ways: [{ system: "website", steps, workedOn: [{ computerId: "studio", computer: "Studio PC", system: "win32", times: isReadyForRoutines ? 2 : 1, lastAt: at, isReadyForRoutines }] }],
  };
};

export function approvedJobs(now = Date.now()): KnownJob[] {
  return [
    {
      id: "start-game", title: "Start a game with an account", where: "Game house", on: "program", computers: ["Studio PC"], isReadyForRoutines: true, learnedAt: now - DAY, usedAt: now,
      changes: ["account", "game"], firstTookMs: 27_000, lastTookMs: 8_000,
      ways: [{ system: "win32", steps: START_A_GAME, workedOn: [{ computerId: "studio", computer: "Studio PC", system: "win32", times: 2, lastAt: now, isReadyForRoutines: true }] }],
    },
    website({ id: "phone-in-cart", title: "Put a phone in the cart", where: "Harbor Phones", at: now - DAY, firstTookMs: 41_000 },
      [{ do: "open", address: ["https://harborphones.example/"] }, { do: "type", name: ["Search"], text: changing("phone") }, { do: "press", name: ["Add to cart"] }]),
    website({ id: "close-ticket", title: "Close a ticket", where: "Deskwell", at: now - 6 * DAY, firstTookMs: 52_000, lastTookMs: 6_000 },
      [{ do: "open", address: ["https://deskwell.example/"] }, { do: "press", name: changing("ticket") }, { do: "press", name: ["Close"] }]),
    website({ id: "last-invoice", title: "Download last month's invoice", where: "Brightbill", at: now - 10 * DAY, firstTookMs: 38_000 },
      [{ do: "open", address: ["https://brightbill.example/"] }, { do: "press", name: ["Invoices"] }, { do: "press", name: ["Download"] }]),
  ];
}

export const withSteps = (job: KnownJob, steps: KnownJobStep[]): KnownJob => ({ ...job, ways: job.ways.map((way): KnownJobWay => ({ ...way, steps })) });

export function onTwoSystems(job: KnownJob): KnownJob {
  const [windows] = job.ways, lastAt = windows!.workedOn[0]!.lastAt - DAY;
  return {
    ...job, computers: ["Studio PC", "Travel laptop"],
    ways: [windows!, { system: "darwin", steps: START_A_GAME_ON_MAC, workedOn: [{ computerId: "travel", computer: "Travel laptop", system: "darwin", times: 1, lastAt, isReadyForRoutines: false }] }],
  };
}

export const stoppedAtStep = (job: KnownJob, step: number): KnownJob => ({ ...job, stoppedLastTime: { system: job.ways[0]!.system, step } });

export const withVeryLongName = (job: KnownJob): KnownJob => ({
  ...job,
  id: `${job.id}-long`,
  title: "Move every unpaid invoice of the last three months into the shared folder and write the totals into the yearly overview",
  where: "Northern Lights Accounting and Bookkeeping Services",
  on: "website",
});

export function manyJobs(count: number, now = Date.now()): KnownJob[] {
  const four = approvedJobs(now);
  return Array.from({ length: count }, (_, index) => {
    const job = four[index % four.length]!;
    return { ...job, id: `${job.id}-${index}`, title: `${job.title} ${index + 1}`, usedAt: now - index * DAY };
  });
}
