import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { isPersistentQuestionCard } from "../../../../packages/shared/ask-question.ts";
import { JOB_OFFER_START_MS, type JobOfferInput } from "../../../../packages/shared/check-in.ts";
import { DATA_DIR } from "../../config.ts";
import type { RuntimeEvent } from "../../contracts.ts";
import { Store } from "../../store.ts";
import { createJobOffers } from "./index.ts";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

const HOTEL: JobOfferInput = { title: "Reply to the harbour hotel", reason: "They asked about your arrival time yesterday.", instructions: "Answer the hotel's mail: arrival around 4 PM on Thursday.", icon: "email" };
const FINE: JobOfferInput = { title: "Pay the harbour parking fine", reason: "It goes up on Friday.", instructions: "Pay fine 4471 with the saved card.", action: "Pay it" };

function world() {
  const store = new Store(() => ({ instanceId: "fixture", model: "fixture-model" }));
  return { store, bot: store.createBot({ name: "Planner" }), file: join(mkdtempSync(join(tmpdir(), "job-offers-")), "job-offers.json") };
}

function fixture({ store, bot, file } = world()) {
  const chat = { free: true, refuses: false };
  const jobs: Array<{ title: string; note: string; engineRefused: () => void }> = [];
  const answered: string[] = [];
  const timers: Array<{ at: number; run: () => void }> = [];
  let now = 0;
  const pass = async (ms: number) => {
    now += ms;
    for (let due = timers.findIndex((timer) => timer.at <= now); due >= 0; due = timers.findIndex((timer) => timer.at <= now)) timers.splice(due, 1)[0]!.run();
    await new Promise((resolve) => setImmediate(resolve));
  };
  const offers = createJobOffers({
    file, store, chatFree: () => chat.free, onAnswered: (threadId, title, press) => answered.push(`${threadId} ${press} ${title}`),
    later: (run, ms) => { timers.push({ at: now + ms, run }); },
    startJob: async (_botId, _threadId, job, engineRefused) => {
      if (chat.refuses) throw new Error("this chat can't take a turn");
      jobs.push({ ...job, engineRefused });
    },
  });
  const lines = () => store.messagesFor(bot.threadId);
  const shown = (messageId: string) => lines().find((message) => message.id === messageId)!.card!.jobOffer!.offers;
  const turnBegins = () => offers.onEvent({ type: "turn.started", threadId: bot.threadId } as RuntimeEvent);
  return { store, bot, file, offers, chat, jobs, answered, pass, lines, shown, turnBegins };
}

it("posts the offers as one card whose title repeats the first, and never hands the page the instructions", () => {
  const { bot, offers, file } = fixture();
  const message = offers.post(bot.id, bot.threadId, [HOTEL, FINE])!;
  expect(message.card).toMatchObject({ title: HOTEL.title, subtitle: HOTEL.reason });
  expect(message.card!.jobOffer!.offers).toEqual([
    { id: "offer-1", state: "open", title: HOTEL.title, reason: HOTEL.reason, icon: "email" },
    { id: "offer-2", state: "open", title: FINE.title, reason: FINE.reason, action: "Pay it" },
  ]);
  expect(JSON.stringify(message)).not.toContain("4 PM on Thursday");
  expect(readFileSync(file, "utf8")).toContain("4 PM on Thursday");
  expect(isPersistentQuestionCard(message.card)).toBe(false);
});

it("drops what a card cannot show: an offer without a reason, an unknown icon, a local address, a main button called Skip", () => {
  const { bot, offers } = fixture();
  expect(offers.post(bot.id, bot.threadId, [{ ...HOTEL, reason: " " }])).toBeNull();
  const message = offers.post(bot.id, bot.threadId, [{ ...HOTEL, icon: "rocket" as never, siteUrl: "https://localhost/x", action: "skip" }, { ...FINE, siteUrl: "https://example.com/pay" }])!;
  expect(message.card!.jobOffer!.offers).toEqual([
    { id: "offer-1", state: "open", title: HOTEL.title, reason: HOTEL.reason },
    { id: "offer-2", state: "open", title: FINE.title, reason: FINE.reason, action: "Pay it", siteUrl: "https://example.com/pay" },
  ]);
});

it("Start marks the offer started, counts as the person's answer, and gives the bot the instructions without a line from the person", async () => {
  const { bot, offers, jobs, answered, lines, shown, pass, turnBegins } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL])!;
  const before = lines().length;
  expect(offers.start(bot.threadId, id, "offer-1")).toEqual({ offer: expect.objectContaining({ state: "started" }) });
  expect(answered).toEqual([`${bot.threadId} start ${HOTEL.title}`]);
  expect(jobs).toEqual([expect.objectContaining({ title: HOTEL.title, note: expect.stringContaining(HOTEL.instructions) })]);
  turnBegins();
  await pass(JOB_OFFER_START_MS * 2);
  expect(shown(id)).toEqual([expect.objectContaining({ state: "started" })]);
  expect(shown(id)[0]!.notStarted).toBeUndefined();
  expect(offers.start(bot.threadId, id, "offer-1")).toEqual({ refused: "started" });
  expect(offers.skip(bot.threadId, id, "offer-1")).toEqual({ refused: "started" });
  expect(lines()).toHaveLength(before);
  expect(jobs).toHaveLength(1);
});

it("Skip marks the offer skipped and counts as an answer, and Start still works after it", () => {
  const { bot, offers, jobs, answered, shown } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL, FINE])!;
  expect(offers.skip(bot.threadId, id, "offer-2")).toEqual({ offer: expect.objectContaining({ id: "offer-2", state: "skipped" }) });
  expect(shown(id).map((offer) => offer.state)).toEqual(["open", "skipped"]);
  expect(jobs).toEqual([]);
  expect(offers.start(bot.threadId, id, "offer-2")).toEqual({ offer: expect.objectContaining({ state: "started" }) });
  expect(jobs[0]!.note).toContain("Pay it");
  expect(jobs[0]!.note).toContain(FINE.instructions);
  expect(answered).toEqual([`${bot.threadId} skip ${FINE.title}`, `${bot.threadId} start ${FINE.title}`]);
});

it("waits for a busy chat, and starts the job once the chat is free", async () => {
  const { bot, offers, chat, jobs, pass, shown, turnBegins } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL])!;
  chat.free = false;
  offers.start(bot.threadId, id, "offer-1");
  await pass(JOB_OFFER_START_MS * 3);
  expect(jobs).toEqual([]);
  expect(shown(id)[0]!.state).toBe("started");
  chat.free = true;
  await pass(1_000);
  expect(jobs).toHaveLength(1);
  turnBegins();
  await pass(JOB_OFFER_START_MS * 2);
  expect(shown(id)[0]).toMatchObject({ state: "started" });
});

it("opens the card again when the turn never begins, and a second Start can go through", async () => {
  const { bot, offers, jobs, pass, shown, turnBegins } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL])!;
  offers.start(bot.threadId, id, "offer-1");
  await pass(JOB_OFFER_START_MS - 1);
  expect(shown(id)[0]!.state).toBe("started");
  await pass(1);
  expect(shown(id)[0]).toMatchObject({ state: "open", notStarted: true });
  expect(offers.start(bot.threadId, id, "offer-1")).toEqual({ offer: expect.objectContaining({ state: "started" }) });
  expect(jobs).toHaveLength(2);
  turnBegins();
  await pass(JOB_OFFER_START_MS * 2);
  expect(shown(id)[0]!.state).toBe("started");
  expect(shown(id)[0]!.notStarted).toBeUndefined();
});

it("opens the card again at once when the chat refuses the turn or the engine does", async () => {
  const { bot, offers, chat, jobs, pass, shown } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL, FINE])!;
  chat.refuses = true;
  offers.start(bot.threadId, id, "offer-1");
  await pass(0);
  expect(shown(id)[0]).toMatchObject({ state: "open", notStarted: true });
  chat.refuses = false;
  offers.start(bot.threadId, id, "offer-2");
  jobs[0]!.engineRefused();
  expect(shown(id)[1]).toMatchObject({ state: "open", notStarted: true });
});

it("opens a card again after a restart that came before its turn began", () => {
  const first = fixture();
  const { id } = first.offers.post(first.bot.id, first.bot.threadId, [HOTEL])!;
  first.chat.free = false;
  first.offers.start(first.bot.threadId, id, "offer-1");
  const second = fixture(first);
  expect(second.shown(id)[0]).toMatchObject({ state: "open", notStarted: true });
  expect(second.offers.start(first.bot.threadId, id, "offer-1")).toEqual({ offer: expect.objectContaining({ state: "started" }) });
  expect(second.jobs[0]!.note).toContain(HOTEL.instructions);
});

it("answers unknown for an offer that is not in the chat", () => {
  const { bot, offers, answered } = fixture();
  const { id } = offers.post(bot.id, bot.threadId, [HOTEL])!;
  expect(offers.start(bot.threadId, id, "offer-9")).toEqual({ refused: "unknown" });
  expect(offers.skip(bot.threadId, "no-such-message", "offer-1")).toEqual({ refused: "unknown" });
  expect(answered).toEqual([]);
});
