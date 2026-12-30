import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });

const letterTo = (name: string, subject: string, text: string) => ({ to: [`${name}@example.com`], subject, text });
const toBen = letterTo("ben", "Dinner", "Come on Friday."), toCleo = letterTo("cleo", "Party", "Come on Sunday.");
const toDan = letterTo("dan", "Garden", "Bring a spade."), toHugo = letterTo("hugo", "Keys", "They are with Ida.");
const toJon = letterTo("jon", "Boat", "It leaves at ten."), toKim = letterTo("kim", "Train", "It leaves at eleven.");

mappedTest("T-G6", ["G5.1"], async (step) => {
  const { person, checkingAi } = tako;
  const mailbox = new PretendMailbox("ada@example.com", certificate);
  await tako.connects(mailbox);
  const writesTo = (name: string, letter: ReturnType<typeof letterTo>) => ({
    [`Write to ${name}`]: async (turn: Turn) => {
      await turn.uses("email_send_message", letter);
      return `The letter to ${name} is written.`;
    },
  });
  const noa = await person.makesBot("Noa", {
    ...writesTo("Ben", toBen), ...writesTo("Cleo", toCleo), ...writesTo("Dan", toDan),
    ...writesTo("Hugo", toHugo), ...writesTo("Jon", toJon), ...writesTo("Kim", toKim),
    "News about an email you prepared": async () => "Good to know.",
  });
  let timesNoaHeardBack = 0;
  const noaHearsBack = () => person.sees(noa, "Good to know.", ++timesNoaHeardBack);
  const isShownTheMailTo = async (name: string) => {
    await person.writes(noa, `Write to ${name}`);
    return await person.isShownTheMail(noa);
  };

  await step("Supervised shows a mail on a card, and Send pressed twice sends exactly that, once", async () => {
    const card = await isShownTheMailTo("Ben");
    expect(card.email).toMatchObject({ to: toBen.to, subject: toBen.subject, body: toBen.text });
    expect(mailbox.sent).toEqual([]);
    await Promise.all([person.saysYes(noa, card), person.saysYes(noa, card)]);
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toBen]);
  });

  await step("Auto shows it too, and Don't send sends nothing", async () => {
    await person.choosesMode("auto");
    checkingAi.fromNowOn("goes by the rules and the person's words");
    await person.saysNo(noa, await isShownTheMailTo("Cleo"));
    await person.saysYes(noa, await isShownTheMailTo("Dan"));
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toBen, toDan]);
  });

  await step("Full access sends without a card", async () => {
    await person.choosesMode("full");
    await person.writes(noa, "Write to Hugo");
    await person.sees(noa, "The letter to Hugo is written.");
    expect((await person.chatWith(noa)).filter(({ card }) => card && !card.answered)).toEqual([]);
    expect(mailbox.sent).toEqual([toBen, toDan, toHugo]);
  });

  await step("Killed after Send, before the mail server answered, Tako does not send it again", async () => {
    await person.choosesMode("auto");
    const card = await isShownTheMailTo("Jon");
    mailbox.holdsItsNextAnswer();
    await person.saysYes(noa, card);
    await mailbox.hasTaken(4);
    await tako.isKilledAndStartsAgain();
    await person.cardShows(noa, card, "that nobody knows whether it was sent", ({ sendResult }) => sendResult?.state === "unknown");
    await noaHearsBack();
    await person.saysYes(noa, await isShownTheMailTo("Kim"));
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toBen, toDan, toHugo, toJon, toKim]);
  });
});
