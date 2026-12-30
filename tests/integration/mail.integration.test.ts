import { rmSync, writeFileSync } from "node:fs";
import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { takoForThisFile } from "../base/tako.ts";

const TEN_MINUTES = 600_000;
const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "auto", trusts: certificate });
const hearsBack = { "News about an email you prepared": async () => "Good to know." };

mappedTest("T-G6", ["H3.1"], async (step) => {
  const { person, checkingAi } = tako;
  checkingAi.fromNowOn("goes by the rules and the person's words");
  const account = "ada@example.com", mailbox = new PretendMailbox(account, certificate);
  mailbox.receives({ id: "<lunch@example.com>", from: "ben@example.com", subject: "Lunch", text: "Shall we meet at noon?" });
  const noa = await person.makesBot("Noa", {
    "Read my mail": async (turn) => {
      const { from, text } = JSON.parse(await turn.uses("email_read_message", { account, uid: 1 })) as { from: string; text: string };
      return `${from} asks: ${text}`;
    },
    "Say yes to Ben": async (turn) => {
      await turn.uses("email_send_message", { account, to: ["ben@example.com"], subject: "Re: Lunch", text: "Noon is fine.", reply_to_uid: 1 });
      return "The answer to Ben is written.";
    },
    ...hearsBack,
  });

  await step("A mailbox is connected, and a bot reads a mail in it", async () => {
    await tako.connects(mailbox);
    await person.writes(noa, "Read my mail");
    await person.sees(noa, "ben@example.com asks: Shall we meet at noon?");
  });

  await step("Its answer arrives in the conversation it answers", async () => {
    await person.writes(noa, "Say yes to Ben");
    await person.saysYes(noa, await person.isShownTheMail(noa));
    await person.sees(noa, "Good to know.");
    expect(mailbox.sent).toEqual([{ to: ["ben@example.com"], subject: "Re: Lunch", text: "Noon is fine.", answers: "<lunch@example.com>" }]);
  });
});

mappedTest("T-G6", ["G5.2"], async (step) => {
  const { person } = tako;
  const account = "bea@example.com", mailbox = new PretendMailbox(account, certificate);
  mailbox.receives({ id: "<list@example.com>", from: "cleo@example.com", subject: "List", text: "Here it is.", file: { name: "list.txt", content: "4 chairs" } });
  await tako.connects(mailbox);
  let list = "";
  const sendsTheList = (about: string) => async (turn: Turn) => {
    await turn.uses("email_send_message", { account, to: ["dan@example.com"], subject: about, text: "This is the list.", attachments: [list] });
    return `${about} is written.`;
  };
  const bo = await person.makesBot("Bo", {
    "Greet Dan": async (turn) => {
      await turn.uses("email_send_message", { account, to: ["dan@example.com"], subject: "Hello", text: "See you on Friday." });
      return "The greeting is written.";
    },
    "Save the list": async (turn) => {
      const { attachments } = JSON.parse(await turn.uses("email_read_message", { account, uid: 1, save_attachments: true })) as { attachments: { savedTo: string }[] };
      list = attachments[0]!.savedTo;
      return "The list is saved.";
    },
    "Send the first list": sendsTheList("First list"),
    "Send the second list": sendsTheList("Second list"),
    ...hearsBack,
  });
  const greeting = { to: ["dan@example.com"], subject: "Hello", text: "See you on Sunday." };

  await step("Changed on another device meanwhile, the old version is not sent", async () => {
    await person.writes(bo, "Greet Dan");
    const old = await person.isShownTheMail(bo);
    await person.changesTheMail(bo, old, { body: greeting.text });
    await expect(person.saysYes(bo, old)).rejects.toThrow("changed since you opened it");
    await person.saysYes(bo, await person.isShownTheMail(bo));
    await person.sees(bo, "Good to know.");
    expect(mailbox.sent).toEqual([greeting]);
  });

  await step("The attached file changed after the card was shown: nothing goes out, and the card opens again with the file as it is", async () => {
    await person.writes(bo, "Save the list");
    await person.sees(bo, "The list is saved.");
    await person.writes(bo, "Send the first list");
    const card = await person.isShownTheMail(bo);
    expect(card.email?.files).toEqual([{ name: "list.txt", size: "4 chairs".length }]);
    writeFileSync(list, "4 chairs, 1 table");
    await person.saysYes(bo, card);
    const again = await person.cardShows(bo, card, "that the file changed", ({ emailProblem }) => emailProblem?.kind === "changed");
    expect(again.email?.files).toEqual([{ name: "list.txt", size: "4 chairs, 1 table".length }]);
    expect(mailbox.sent).toEqual([greeting]);
    await person.saysYes(bo, await person.isShownTheMail(bo));
    await person.sees(bo, "Good to know.", 2);
    expect(mailbox.sent.slice(1)).toEqual([{ to: ["dan@example.com"], subject: "First list", text: "This is the list.", files: [{ name: "list.txt", content: "4 chairs, 1 table" }] }]);
  });

  await step("The attached file was deleted after the card was shown: nothing goes out, and the card opens again", async () => {
    await person.writes(bo, "Send the second list");
    const card = await person.isShownTheMail(bo);
    rmSync(list);
    await person.saysYes(bo, card);
    await person.cardShows(bo, card, "that the file is gone", ({ emailProblem }) => emailProblem?.kind === "gone");
    expect((await person.isAskedOnACard(bo)).requestId).toBe(card.requestId);
    expect(mailbox.sent).toHaveLength(2);
  });
});

mappedTest("T-G6", ["G5.3"], async (step) => {
  const { person, clock } = tako;
  const account = "eve@example.com", mailbox = new PretendMailbox(account, certificate);
  await tako.connects(mailbox);
  const letterTo = (to: string) => ({ to: [to], subject: "Boat", text: "It leaves at ten." });
  const writesTo = (to: string) => async (turn: Turn) => {
    await turn.uses("email_send_message", { account, ...letterTo(to) });
    return "It is written.";
  };
  const ivo = await person.makesBot("Ivo", { "Write to Finn": writesTo("finn@example.com"), "Write to Gina": writesTo("gina@example.com"), ...hearsBack });

  await step("The mail server's answer is lost: the card says that it isn't sure", async () => {
    await person.writes(ivo, "Write to Finn");
    const card = await person.isShownTheMail(ivo);
    mailbox.losesItsNextAnswer();
    await person.saysYes(ivo, card);
    await person.cardShows(ivo, card, "that nobody knows whether it was sent", ({ sendResult }) => sendResult?.state === "unknown");
    await person.sees(ivo, "Good to know.");
  });

  await step("Nothing is sent a second time by itself", async () => {
    await clock.goesOnTo(clock.now() + TEN_MINUTES);
    await person.writes(ivo, "Write to Gina");
    await person.saysYes(ivo, await person.isShownTheMail(ivo));
    await person.sees(ivo, "Good to know.", 2);
    expect(mailbox.sent).toEqual([letterTo("finn@example.com"), letterTo("gina@example.com")]);
  });
});
