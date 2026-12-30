import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-B4", ["A10.2"], async (step) => {
  const { person } = tako;
  const otherDevice = await tako.personOnAnotherDevice();
  const mia = await person.makesBot("Mia", { "Where is the owl": async () => "In the oak." });
  const [page, otherPage] = [await person.opensAPretendPage(), await otherDevice.opensAPretendPage()];
  const isUnread = async (isIt: boolean) => {
    for (const one of [page, otherPage]) await person.findsOut(`the chat is ${isIt ? "unread" : "read"}`, async () => expect(Boolean(one.knows(mia).unread)).toBe(isIt));
  };

  await step("A chat with a new answer is unread on both devices", async () => {
    await person.writes(mia, "Where is the owl?");
    await person.seesTheEndOfTheTurn(mia, "In the oak.");
    await isUnread(true);
  });
  await step("Read on one, it is read on the other too, and so is its notification", async () => {
    const newsForTheOther = await otherDevice.watchesLive();
    await person.asks("POST", `/api/bots/${mia.id}/read`, { threadId: mia.threadId });
    await isUnread(false);
    await newsForTheOther.shows(`"kind":"notifications.read","threadId":"${mia.threadId}"`);
  });
});

mappedTest("T-B4", ["B3.1"], async (step) => {
  const { person } = tako;
  const otherDevice = await tako.personOnAnotherDevice();
  const noa = await person.makesBot("Noa", {
    "Find me a boat": async (turn) => {
      await turn.uses("ask_user", { questions: [{ question: "Which boat?", options: [{ label: "The early one" }, { label: "The late one" }] }] });
      return "Booked.";
    },
  });
  const otherPage = await otherDevice.opensAPretendPage();
  const theOtherShows = async (what: string, checks: () => void) => await person.findsOut(`the other device shows ${what}`, async () => checks());
  const cardOnTheOther = () => otherPage.shows(noa).find(({ card }) => card)?.card;

  await step("A message sent on one device shows on the other, and so does the card the bot answers with", async () => {
    await person.writes(noa, "Find me a boat");
    await theOtherShows("the message and the open card", () => {
      expect(otherPage.shows(noa).map(({ text }) => text)).toContain("Find me a boat");
      expect(cardOnTheOther()).toBeDefined();
      expect(cardOnTheOther()!.answered).toBeUndefined();
    });
  });
  await step("Answered on one, the card is answered on the other, and the bot's words come there too", async () => {
    await person.answers(noa, await person.isAskedOnACard(noa), "The late one");
    await theOtherShows("the answered card and what the bot says", () => {
      expect(cardOnTheOther()!.answeredText).toContain("The late one");
      expect(otherPage.shows(noa).map(({ text }) => text)).toContain("Booked.");
    });
    await person.seesTheEndOfTheTurn(noa, "Booked.");
  });
  await step("A new name shows on the other", async () => {
    await person.asks("PATCH", `/api/bots/${noa.id}`, { name: "Noa the sailor" });
    await theOtherShows("the new name", () => expect(otherPage.knows(noa).name).toBe("Noa the sailor"));
  });
  await step("Messages deleted on one are gone on the other", async () => {
    const { id } = (await person.chatWith(noa)).find(({ text }) => text === "Find me a boat")!;
    await person.asks("POST", `/api/bots/${noa.id}/messages/${id}/truncate`, { threadId: noa.threadId });
    await theOtherShows("the chat without them", () => {
      expect(cardOnTheOther()).toBeUndefined();
      expect(otherPage.shows(noa).map(({ text }) => text)).not.toContain("Find me a boat");
    });
  });
});
