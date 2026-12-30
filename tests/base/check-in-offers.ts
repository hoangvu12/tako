import type { Answers, Turn } from "./pretend-ai.ts";

export const BEFORE_A_CHECK_IN = Date.parse("2030-05-06T07:58:00Z"), CHECK_IN_IS_OVER = Date.parse("2030-05-06T08:10:00Z");

export const waters = (asked: string, plant: string): Answers => ({
  [asked]: async (turn: Turn) => {
    await turn.uses("water_bed", { plant });
    return `The ${plant} got water.`;
  },
});

export const offersToWater = (...plants: string[]): Answers => ({
  "the helper's part": async (turn) => {
    await turn.uses("check_in_hand_in", {
      asked: ["Is there something to do?"], found: ["The plants are dry"],
      note: { found: "The plants are dry", checked: "The garden", goOn: "Look at the plants again" }, report: "The plants are dry.",
    });
    return "The report is handed in.";
  },
  "a report from your check-in": async (turn) => {
    await turn.uses("check_in_message", {
      text: "Your plants are dry.", about: "the dry plants",
      offers: plants.map((plant) => ({ title: `Water the ${plant}`, reason: "They are dry.", instructions: `Give the ${plant} water.` })),
    });
    return "I told them.";
  },
  ...Object.assign({}, ...plants.map((plant) => waters(`Give the ${plant} water`, plant))),
});
