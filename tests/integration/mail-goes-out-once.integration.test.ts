import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers, Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });

const letterTo = (name: string, subject: string, text: string) => ({ to: [`${name}@example.com`], subject, text });
const toBen = letterTo("ben", "Dinner", "Come on Friday."), toCleo = letterTo("cleo", "Party", "Come on Sunday.");
const toDan = letterTo("dan", "Garden", "Bring a spade."), toHugo = letterTo("hugo", "Keys", "They are with Ida.");
const toFinn = letterTo("finn", "Tickets", "I have two."), toGina = letterTo("gina", "Lunch", "At noon by the river.");
const toJon = letterTo("jon", "Boat", "It leaves at ten."), toKim = letterTo("kim", "Train", "It leaves at eleven.");

type Letters = Record<string, ReturnType<typeof letterTo>>;

async function aBotThatWrites(account: string, letters: Letters, alsoAnswers: Answers = {}) {
  const { person } = tako;
  const mailbox = new PretendMailbox(account, certificate);
  mailbox.receives({ id: "<lunch@example.com>", from: "ben@example.com", subject: "Lunch", text: "Shall we meet at noon?" });
  await tako.connects(mailbox);
  const noa = await person.makesBot("Noa", {
    ...Object.fromEntries(Object.entries(letters).map(([name, letter]) => [`Write to ${name}`, async (turn: Turn) => {
      await turn.uses("email_send_message", { account, ...letter });
      return `The letter to ${name} is written.`;
    }])),
    "News about an email you prepared": async () => "Good to know.",
    ...alsoAnswers,
  });
  let timesNoaHeardBack = 0;
  const noaHearsBack = () => person.sees(noa, "Good to know.", ++timesNoaHeardBack);
  const isShownTheMailTo = async (name: string) => {
    await person.writes(noa, `Write to ${name}`);
    return await person.isShownTheMail(noa);
  };
  return { mailbox, noa, noaHearsBack, isShownTheMailTo };
}

mappedTest("T-G6", ["G5.1-supervised"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const account = "ada@example.com";
  const { mailbox, noa, noaHearsBack, isShownTheMailTo } = await aBotThatWrites(account, { Ben: toBen }, {
    "Read my mail": async (turn) => (JSON.parse(await turn.uses("email_read_message", { account, uid: 1 })) as { text: string }).text,
    "Archive it": async (turn) => {
      await turn.uses("email_archive_messages", { account, uids: [1] });
      return "It stays where it is.";
    },
  });

  await step("Supervised shows a mail on a card, and Send pressed twice sends exactly that, once", async () => {
    const card = await isShownTheMailTo("Ben");
    expect(card.email).toMatchObject({ to: toBen.to, subject: toBen.subject, body: toBen.text });
    expect(mailbox.sent).toEqual([]);
    await Promise.all([person.saysYes(noa, card), person.saysYes(noa, card)]);
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toBen]);
  });

  await step("Supervised asks nothing to read a mail, and asks before one is archived", async () => {
    await person.writes(noa, "Read my mail");
    await person.sees(noa, "Shall we meet at noon?");
    expect((await person.chatWith(noa)).filter(({ card }) => card && !card.email)).toEqual([]);
    await person.writes(noa, "Archive it");
    await person.saysNo(noa, await person.isAskedOnACard(noa));
    await person.sees(noa, "It stays where it is.");
  });
});

mappedTest("T-G6", ["G5.1-auto-and-full"], async (step) => {
  const { person, checkingAi } = tako;
  const account = "bea@example.com";
  const { mailbox, noa, noaHearsBack, isShownTheMailTo } = await aBotThatWrites(account, { Cleo: toCleo, Dan: toDan, Finn: toFinn, Gina: toGina, Hugo: toHugo });

  await step("Auto shows it too, and Don't send sends nothing", async () => {
    await person.choosesMode("auto");
    checkingAi.fromNowOn("goes by the rules and the person's words");
    await person.saysNo(noa, await isShownTheMailTo("Cleo"));
    await person.saysYes(noa, await isShownTheMailTo("Dan"));
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toDan]);
  });

  await step("Auto sends without a card when a Never ask rule covers the mail, or the person gave its words and who gets it", async () => {
    await person.asks("POST", "/api/permission-rules", { list: "neverAsk", rule: `Letters to "${toFinn.to[0]}"` });
    await person.writes(noa, "Write to Finn");
    await person.sees(noa, "The letter to Finn is written.");
    await person.writes(noa, `Write to Gina (${toGina.to[0]}) from ${account}: "${toGina.subject}", "${toGina.text}"`);
    await person.sees(noa, "The letter to Gina is written.");
    expect(mailbox.sent).toEqual([toDan, toFinn, toGina]);
  });

  await step("A mail the person refused is shown again, also when they gave its words and who gets it", async () => {
    await person.writes(noa, `Write to Cleo (${toCleo.to[0]}) from ${account}: "${toCleo.subject}", "${toCleo.text}"`);
    await person.saysNo(noa, await person.isShownTheMail(noa));
    expect(mailbox.sent).toEqual([toDan, toFinn, toGina]);
  });

  await step("Full access sends without a card", async () => {
    await person.choosesMode("full");
    await person.writes(noa, "Write to Hugo");
    await person.sees(noa, "The letter to Hugo is written.");
    expect((await person.chatWith(noa)).filter(({ card }) => card && !card.answered)).toEqual([]);
    expect(mailbox.sent).toEqual([toDan, toFinn, toGina, toHugo]);
  });
});

mappedTest("T-G6", ["G5.1-killed"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const { mailbox, noa, noaHearsBack, isShownTheMailTo } = await aBotThatWrites("eve@example.com", { Jon: toJon, Kim: toKim });

  await step("Killed after Send, before the mail server answered, Tako does not send it again", async () => {
    const card = await isShownTheMailTo("Jon");
    mailbox.holdsItsNextAnswer();
    await person.saysYes(noa, card);
    await mailbox.hasTaken(1);
    await tako.isKilledAndStartsAgain();
    await person.cardShows(noa, card, "that nobody knows whether it was sent", ({ sendResult }) => sendResult?.state === "unknown");
    await noaHearsBack();
    await person.saysYes(noa, await isShownTheMailTo("Kim"));
    await noaHearsBack();
    expect(mailbox.sent).toEqual([toJon, toKim]);
  });
});
