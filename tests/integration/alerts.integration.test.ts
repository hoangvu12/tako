import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendPhones } from "../base/pretend-phones.ts";
import { takoForThisFile } from "../base/tako.ts";

const phones = new PretendPhones();
const tako = takoForThisFile({ permissionMode: "auto", phones });
const WAITS_FOR_THE_PERSON_TO_READ_IT_MS = 5_000;

const asks = (question: string) => async (turn: Turn) => {
  await turn.uses("ask_user", { questions: [{ question, options: [{ label: "The early one" }, { label: "The late one" }] }] });
  return "I'll take that one.";
};
const alertsGoToPhones = async () => { await tako.clock.goesOnTo(tako.clock.now() + WAITS_FOR_THE_PERSON_TO_READ_IT_MS, { mayCallsStayOpen: true }); };

mappedTest("T-F10", ["F7.1", "O3.1"], async (step) => {
  const { person } = tako;
  const phone = await tako.linksAPhone(phones), otherDevice = await tako.personOnAnotherDevice();
  const [mia, nova, kim, lea] = await Promise.all([
    person.makesBot("Mia", { "Book the train": asks("Which train?") }), person.makesBot("Nova", { "Book the boat": asks("Which boat?") }),
    person.makesBot("Kim", { "Book the bus": asks("Which bus?") }), person.makesBot("Lea", { "Book the plane": asks("Which plane?") }),
  ]);
  const questionsOf = async (bot: typeof mia) => (await person.notificationsOf(bot)).filter(({ kind }) => kind === "question");
  const rangWith = (question: string) => phone.rang.filter((words) => words.includes(question));

  await step("A bot's question gives one alert that leads to its chat, and it reaches the linked phone once, readable only there", async () => {
    await person.writes(mia, "Book the train");
    await person.isAskedOnACard(mia);
    await person.isNotified(mia, "Which train?");
    await alertsGoToPhones();
    await person.findsOut("the phone rings", async () => expect(rangWith("Which train?")).toHaveLength(1));
    expect(await questionsOf(mia)).toEqual([expect.objectContaining({ threadId: mia.threadId, read: false })]);
    expect(phone.shows.map(({ threadId }) => threadId)).toEqual([mia.threadId]);
    expect(phones.everythingSent).not.toContain("train");
  });

  await step("Opened and answered on one device, the alert is gone on every other", async () => {
    await otherDevice.reads(mia);
    await otherDevice.answers(mia, await person.isAskedOnACard(mia), "The late one");
    await person.findsOut("the alert is read", async () => expect(await questionsOf(mia)).toEqual([expect.objectContaining({ read: true })]));
    await person.findsOut("the phone shows it no more", async () => expect(phone.shows.filter(({ words }) => words.includes("Which train?"))).toEqual([]));
  });

  await step("A question already read on the computer does not reach the phone, and a silenced bot gives no alert at all", async () => {
    await person.silences(kim);
    await Promise.all([person.writes(nova, "Book the boat"), person.writes(kim, "Book the bus")]);
    await Promise.all([person.isAskedOnACard(kim), person.isNotified(nova, "Which boat?")]);
    await person.reads(nova);
    await person.writes(lea, "Book the plane");
    await person.isNotified(lea, "Which plane?");
    await alertsGoToPhones();
    await person.findsOut("the phone rings for the plane", async () => expect(rangWith("Which plane?")).toHaveLength(1));
    expect([rangWith("Which boat?"), rangWith("Which bus?"), await person.notificationsOf(kim)]).toEqual([[], [], []]);
    expect(rangWith("Which train?")).toHaveLength(1);
  });
});

mappedTest("T-O1", ["O1.1"], async (step) => {
  const { person } = tako;
  const kept = await tako.linksAPhone(phones), removed = await tako.linksAPhone(phones);
  const ida = await person.makesBot("Ida", { "Is the tram late": async () => "The tram is late.", "Is the ferry late": async () => "The ferry is late." });
  const ring = async (theirs: (typeof kept)[], answer: string) => {
    await person.isNotified(ida, answer);
    await alertsGoToPhones();
    await person.findsOut("the phone rings", async () => { for (const { rang } of theirs) expect(rang.join()).toContain(answer); });
  };
  await person.writes(ida, "Is the tram late");
  await ring([kept, removed], "The tram is late.");

  await step("A phone that the person removed rings no more, and the other one still does", async () => {
    await person.removesThePhone(removed);
    await person.writes(ida, "Is the ferry late");
    await ring([kept], "The ferry is late.");
    await alertsGoToPhones();
    expect(removed.rang.join()).not.toContain("The ferry is late.");
  });
});
