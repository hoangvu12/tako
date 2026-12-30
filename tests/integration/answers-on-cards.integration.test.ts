import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });
const lit = (room: string) => ({ tool: "light_lamp", input: { room } });

mappedTest("T-G4", ["G4.1"], async (step) => {
  const { person } = tako;
  const house = new PretendService("house", { light_lamp: "changes" });
  await person.adds(house);
  const heard: string[] = [];
  const lights = (room: string) => ({
    [`Light the ${room}`]: async (turn: Turn) => {
      heard.push(await turn.uses("light_lamp", { room }));
      return `The ${room} is lit, or it was not allowed.`;
    },
  });
  const noa = await person.makesBot("Noa", { ...lights("kitchen"), ...lights("hall"), ...lights("attic") });
  const isAskedAbout = async (room: string) => {
    await person.writes(noa, `Light the ${room}`);
    return await person.isAskedOnACard(noa);
  };

  await step("Allow runs exactly what the card shows, and the bot hears what came of it", async () => {
    const card = await isAskedAbout("kitchen");
    expect(JSON.stringify(card)).toContain("kitchen");
    await person.saysYes(noa, card);
    await person.sees(noa, "The kitchen is lit, or it was not allowed.");
    expect(house.got).toEqual([lit("kitchen")]);
    expect(heard).toEqual(["Done."]);
  });

  await step("Deny runs nothing, and the bot hears that too", async () => {
    await person.saysNo(noa, await isAskedAbout("hall"));
    await person.sees(noa, "The hall is lit, or it was not allowed.");
    expect(house.got).toEqual([lit("kitchen")]);
    expect(heard[1]).toContain("denied");
  });

  await step("A yes that comes as an ordinary message, as a pasted one does, allows nothing", async () => {
    const card = await isAskedAbout("attic");
    await person.writesMeanwhile(noa, "yes");
    await Promise.allSettled([person.saysNo(noa, card)]);
    await person.sees(noa, "The attic is lit, or it was not allowed.");
    expect(house.got).toEqual([lit("kitchen")]);
  });
});

mappedTest("T-G4", ["G5.4"], async (step) => {
  const { person } = tako;
  const mailbox = new PretendMailbox("ada@example.com", certificate);
  await tako.connects(mailbox);
  const bo = await person.makesBot("Bo", {
    "Greet Dan": async (turn) => {
      await turn.uses("email_send_message", { to: ["dan@example.com"], subject: "Hello", text: "See you on Friday." });
      return "The greeting is written.";
    },
    "News about an email you prepared": async () => "Good to know.",
  });

  await step("The words are changed on the draft and sent with one press: the changed words arrive", async () => {
    await person.writes(bo, "Greet Dan");
    await person.saysYes(bo, await person.isShownTheMail(bo), { subject: "Hi", body: "See you on Sunday." });
    await person.sees(bo, "Good to know.");
    expect(mailbox.sent).toEqual([{ to: ["dan@example.com"], subject: "Hi", text: "See you on Sunday." }]);
  });
});
