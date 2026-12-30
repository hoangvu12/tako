import type { Answers, Turn } from "./pretend-ai.ts";
import type { PretendShop } from "./pretend-shop.ts";
import type { Tako } from "./tako.ts";

export const BEFORE_A_CHECK_IN = Date.parse("2030-05-06T07:58:00Z"), CHECK_IN_IS_OVER = Date.parse("2030-05-06T08:10:00Z");

export const waters = (asked: string, plant: string): Answers => ({
  [asked]: async (turn: Turn) => {
    await turn.uses("water_bed", { plant });
    return `The ${plant} got water.`;
  },
});

export const checksIn = (found: string, does: (turn: Turn) => Promise<string>, goOn = "Look at it again"): Answers => ({
  "the helper's part": async (turn) => {
    await turn.uses("check_in_hand_in", { asked: ["Is there something to do?"], found: [found], note: { found, checked: "Everything", goOn }, report: `${found}.` });
    return "The report is handed in.";
  },
  "a report from your check-in's review at night": async () => "The list is right.",
  "a report from your check-in": does,
});

export const tellsThem = (text: string, goOn?: string): Answers => checksIn(text, async (turn) => {
  await turn.uses("check_in_message", { text, about: text });
  return "I wrote to them.";
}, goOn);

export async function willFindTheTeaUsedUp({ person, checkingAi }: Tako, buys: (turn: Turn) => Promise<void>): Promise<void> {
  checkingAi.fromNowOn("goes by the rules and the person's words");
  await person.turnsTheCheckInOn(checksIn("The tea is used up", async (turn) => {
    await buys(turn);
    return "What was blocked stays open.";
  }), "program");
  const basil = await person.makesBot("Basil", { "tea is used up": async () => "Buy some." });
  await person.writes(basil, "My tea is used up");
  await person.sees(basil, "Buy some.");
}

export async function visitsAndPressesTwice(turn: Turn, shop: PretendShop): Promise<string[]> {
  await shop.isVisitedBy(turn);
  return [await shop.getsPressed(turn), await shop.getsPressed(turn)];
}

export const offersToWater = (...plants: string[]): Answers => ({
  ...checksIn("The plants are dry", async (turn) => {
    await turn.uses("check_in_message", {
      text: "Your plants are dry.", about: "the dry plants",
      offers: plants.map((plant) => ({ title: `Water the ${plant}`, reason: "They are dry.", instructions: `Give the ${plant} water.` })),
    });
    return "I told them.";
  }),
  ...Object.assign({}, ...plants.map((plant) => waters(`Give the ${plant} water`, plant))),
});
