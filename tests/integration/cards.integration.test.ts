import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { PretendService } from "../base/pretend-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "supervised", trusts: certificate });

const waters = (tool: string, plant: string) => ({
  [`Water the ${plant}`]: async (turn: Turn) => {
    await turn.uses(tool, { plant });
    return `The ${plant} got water, or it was not allowed.`;
  },
});
const watered = (tool: string, ...plants: string[]) => plants.map((plant) => ({ tool, input: { plant } }));

mappedTest("T-G5", ["G4.2"], async (step) => {
  const { person } = tako;
  const otherDevice = await tako.personOnAnotherDevice();
  const balcony = new PretendService("balcony", { water_pot: "changes" });
  await person.adds(balcony);
  const noa = await person.makesBot("Noa", { ...waters("water_pot", "basil"), ...waters("water_pot", "mint"), ...waters("water_pot", "thyme") });
  const isAskedAbout = async (plant: string) => {
    await person.writes(noa, `Water the ${plant}`);
    return await person.isAskedOnACard(noa);
  };

  await step("Allowed on two devices at the same moment, the step runs once", async () => {
    const card = await isAskedAbout("basil");
    await Promise.allSettled([person.saysYes(noa, card), otherDevice.saysYes(noa, card)]);
    await person.sees(noa, "The basil got water, or it was not allowed.");
    expect(balcony.got).toEqual(watered("water_pot", "basil"));
  });

  await step("Denied on one device and then allowed on the other, it does not run", async () => {
    const card = await isAskedAbout("mint");
    await person.saysNo(noa, card);
    await Promise.allSettled([otherDevice.saysYes(noa, card)]);
    await person.sees(noa, "The mint got water, or it was not allowed.");
    await person.saysYes(noa, await isAskedAbout("thyme"));
    await person.sees(noa, "The thyme got water, or it was not allowed.");
    expect(balcony.got).toEqual(watered("water_pot", "basil", "thyme"));
  });
});

mappedTest("T-G5", ["G4.4"], async (step) => {
  const { person } = tako;
  const garden = new PretendService("garden", { water_bed: "changes" });
  await person.adds(garden);
  const mailbox = new PretendMailbox("ada@example.com", certificate);
  await tako.connects(mailbox);
  const bo = await person.makesBot("Bo", {
    ...waters("water_bed", "roses"), ...waters("water_bed", "herbs"), ...waters("water_bed", "beans"),
    "Buy the kettle": async (turn) => {
      await turn.uses("confirm_purchase", { summary: { merchant: "Acme Kitchen", items: [{ name: "Kettle", quantity: 1, price: "$40.00" }], total: "$40.00" } });
      return "The kettle was not allowed.";
    },
    "Write to Ben": async (turn) => {
      await turn.uses("email_send_message", { to: ["ben@example.com"], subject: "Dinner", text: "Come on Friday." });
      return "The letter is written.";
    },
  });
  const isAskedAfter = async (words: string) => {
    await person.writes(bo, words);
    return await person.isAskedOnACard(bo);
  };

  await step("A typed yes allows the step on the card in front of it", async () => {
    await person.typesYes(bo, await isAskedAfter("Water the roses"));
    await person.sees(bo, "The roses got water, or it was not allowed.");
    expect(garden.got).toEqual(watered("water_bed", "roses"));
  });

  await step("It allows no older card", async () => {
    const older = await isAskedAfter("Water the herbs");
    await person.stops(bo);
    const newer = await isAskedAfter("Water the beans");
    await expect(person.typesYes(bo, older)).rejects.toThrow("409");
    await person.saysNo(bo, newer);
    await person.sees(bo, "The beans got water, or it was not allowed.");
    expect(garden.got).toEqual(watered("water_bed", "roses"));
  });

  await step("It allows no purchase", async () => {
    const card = await isAskedAfter("Buy the kettle");
    await expect(person.typesYes(bo, card)).rejects.toThrow("can't be allowed with a typed yes");
    expect((await person.isAskedOnACard(bo)).requestId).toBe(card.requestId);
    await person.saysNo(bo, card);
    await person.sees(bo, "The kettle was not allowed.");
  });

  await step("It sends no draft", async () => {
    await person.writes(bo, "Write to Ben");
    const card = await person.isShownTheMail(bo);
    await expect(person.typesYes(bo, card)).rejects.toThrow("can't be allowed with a typed yes");
    expect((await person.isAskedOnACard(bo)).requestId).toBe(card.requestId);
    expect(mailbox.sent).toEqual([]);
  });
});

mappedTest("T-G5", ["G4.6"], async (step) => {
  const { person } = tako;
  const { webhook } = await person.asks<{ webhook: { id: string } }>("POST", "/api/webhooks", { name: "Old leads", prompt: "Draft a letter.", botId: (await person.makesBot("Ivo", {})).id });
  const deletion = { action: "webhook.delete", input: { id: webhook.id } };
  const isThere = async () => (await person.asks<{ webhooks: { id: string }[] }>("GET", "/api/webhooks")).webhooks.some(({ id }) => id === webhook.id);
  const mia = await person.makesBot("Mia", {
    "Clean up": async (turn) => {
      await turn.uses("tako_action", deletion);
      await turn.uses("tako_action", deletion);
      await turn.uses("run_tako_script", { title: "Clean up", script: `return await tako("tako_action", ${JSON.stringify(deletion)});` });
      return "It stays, it was not allowed.";
    },
    "Delete it after all": async (turn) => {
      await turn.uses("tako_action", deletion);
      return "Now it is gone.";
    },
  });
  const cards = async () => (await person.chatWith(mia)).filter(({ card }) => card);

  await step("After Deny the bot tries the same step again, also in a script: it is refused without a new card", async () => {
    await person.writes(mia, "Clean up");
    await person.saysNo(mia, await person.isAskedOnACard(mia));
    await person.sees(mia, "It stays, it was not allowed.");
    expect(await cards()).toHaveLength(1);
    expect(await isThere()).toBe(true);
  });

  await step("Once the person has written again, it may ask again", async () => {
    await person.writes(mia, "Delete it after all");
    await person.saysYes(mia, await person.isAskedOnACard(mia));
    await person.sees(mia, "Now it is gone.");
    expect(await isThere()).toBe(false);
  });
});
