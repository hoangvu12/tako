import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });

const letterTo = (name: string) => ({ to: [`${name}@example.com`], subject: "Party", text: `Dear ${name}, come on Friday.` });
const inAScript = (tool: string, input: unknown) => `await tako(${JSON.stringify(tool)}, ${JSON.stringify(input)});`;
const isThere = async ({ id }: WireBot) => (await tako.person.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.some((bot) => bot.id === id);

async function aBotWithAScript(account: string) {
  const { person } = tako;
  const mailbox = new PretendMailbox(account, certificate);
  await tako.connects(mailbox);
  const spare = await person.makesBot("Spare", {});
  const writes = (name: string) => inAScript("EMAIL_SEND_MESSAGE", { account, ...letterTo(name) });
  const noa = await person.makesBot("Noa", {
    "Clean up and invite them": async (turn) => {
      await turn.uses("run_tako_script", { title: "Clean up and invite", script: [inAScript("tako_action", { action: "bot.delete", input: { id: spare.id } }), writes("ben"), writes("cleo")].join("\n") });
      return "The list is ready.";
    },
    "Write to Dan": async (turn) => {
      await turn.uses("email_send_message", { account, ...letterTo("dan") });
      return "The letter to Dan is written.";
    },
    "News about the list from your script": async () => "I know what became of the list.",
    "News about an email you prepared": async () => "Good to know.",
  });
  const isShownTheList = async () => {
    await person.writes(noa, "Clean up and invite them");
    await person.sees(noa, "The list is ready.");
    return await person.isAskedOnACard(noa);
  };
  return { mailbox, spare, noa, isShownTheList };
}

mappedTest("T-G9", ["G7.1-each-once"], async (step) => {
  const { person } = tako;
  const { mailbox, spare, noa, isShownTheList } = await aBotWithAScript("ada@example.com");
  const calm = await person.makesBot("Calm", { "Are you there": async () => "Yes, here." });
  const card = await isShownTheList();

  await step("A script's last steps stand on one card, and none has happened before the yes", async () => {
    expect(card.scriptList?.items.map(({ what }) => what)).toEqual(["bots", "emails", "emails"]);
    await person.writes(calm, "Are you there");
    await person.sees(calm, "Yes, here.");
    expect(await isThere(spare)).toBe(true);
    expect(mailbox.sent).toEqual([]);
  });

  await step("After the yes, also pressed twice, each step runs once and in order", async () => {
    await Promise.allSettled([person.saysYes(noa, card), person.saysYes(noa, card)]);
    await person.sees(noa, "I know what became of the list.");
    await person.writes(noa, "Write to Dan");
    await person.saysYes(noa, await person.isShownTheMail(noa));
    await person.sees(noa, "Good to know.");
    expect(await isThere(spare)).toBe(false);
    expect(mailbox.sent).toEqual([letterTo("ben"), letterTo("cleo"), letterTo("dan")]);
  });
});

mappedTest("T-G9", ["G7.1-killed"], async (step) => {
  const { person } = tako;
  const { mailbox, spare, noa, isShownTheList } = await aBotWithAScript("bea@example.com");
  const card = await isShownTheList();

  await step("Killed in the middle of the list, the card says which steps are done, which is not known and which were not done", async () => {
    mailbox.holdsItsNextAnswer();
    await person.saysYes(noa, card);
    await mailbox.hasTaken(1);
    await tako.isKilledAndStartsAgain();
    const { scriptList } = await person.cardShows(noa, card, "what became of the list", ({ scriptList }) => !scriptList?.items.some(({ state }) => !state || state === "running"));
    expect(scriptList?.items.map(({ state }) => state)).toEqual(["done", "unknown", "failed"]);
    expect(await isThere(spare)).toBe(false);
  });

  await step("None of them runs again", async () => {
    await person.sees(noa, "I know what became of the list.");
    await person.writes(noa, "Write to Dan");
    await person.saysYes(noa, await person.isShownTheMail(noa));
    await person.sees(noa, "Good to know.");
    expect(mailbox.sent).toEqual([letterTo("ben"), letterTo("dan")]);
  });
});
