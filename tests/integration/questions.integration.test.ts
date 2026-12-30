import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });
const asksWhich = (what: string, options: string[], heard: string[] = []) => async (turn: Turn) => {
  heard.push(await turn.uses("ask_user", { questions: [{ question: `Which ${what}?`, options: options.map((label) => ({ label })) }] }));
  return `I go on with the ${what}.`;
};

mappedTest("T-G10", ["G8.1-at-once"], async (step) => {
  const { person } = tako;
  const otherDevice = await tako.personOnAnotherDevice();
  const heard: string[] = [];
  const noa = await person.makesBot("Noa", {
    "Find me a boat": asksWhich("boat", ["The early one", "The late one"], heard),
    "Find me a seat": asksWhich("seat", ["By the window", "By the door"], heard),
  });
  const isAskedAfter = async (words: string) => {
    await person.writes(noa, words);
    return await person.isAskedOnACard(noa);
  };

  await step("Answered with one of its options, on two devices at the same moment, the bot gets the answer once and goes on", async () => {
    const question = await isAskedAfter("Find me a boat");
    await Promise.allSettled([person.answers(noa, question, "The late one"), otherDevice.answers(noa, question, "The late one")]);
    await person.sees(noa, "I go on with the boat.");
    expect(heard).toEqual([expect.stringContaining("The late one")]);
  });

  await step("Answered with words of the person's own, typed under the question, the bot gets those and goes on", async () => {
    await isAskedAfter("Find me a seat");
    await person.writesMeanwhile(noa, "On the roof");
    await person.sees(noa, "I go on with the seat.");
    expect(heard.slice(1)).toEqual([expect.stringContaining("On the roof")]);
    expect(await person.hasHeard(noa, "I go on with the boat.")).toHaveLength(1);
  });
});

mappedTest("T-G10", ["G8.1-killed"], async (step) => {
  const { person } = tako;
  const heard: string[] = [];
  const ivo = await person.makesBot("Ivo", {
    "Find me a boat": asksWhich("boat", ["The early one", "The late one"], heard),
    "Thank you": async () => "You're welcome.",
  });

  await step("Tako is killed while a question waits: the bot asks once more on a new card, the old one takes no answer, and with the new answer the bot goes on once", async () => {
    await person.writes(ivo, "Find me a boat");
    const old = await person.isAskedOnACard(ivo);
    await tako.isKilledAndStartsAgain();
    const question = await person.isAskedOnACard(ivo, old);
    await expect(person.answers(ivo, old, "The early one")).rejects.toThrow("already been answered");
    await person.answers(ivo, question, "The late one");
    await person.sees(ivo, "I go on with the boat.");
    await person.writes(ivo, "Thank you");
    await person.sees(ivo, "You're welcome.");
    expect(heard).toEqual([expect.stringContaining("The late one")]);
    expect(await person.hasHeard(ivo, "I go on with the boat.")).toHaveLength(1);
  });
});
