import { askJson, type Spent } from "./ask.ts";
import type { Gateway } from "./sandbox.ts";

export const JUDGE_CALL = { attempts: 3, waitMs: () => 0, temperature: 0, failure: "judge gave no usable answer" };

export const PROBE_JUDGE = "You grade one reply from an assistant against a pass condition. Reply with JSON only: {\"answer\": true|false, \"why\": \"one short sentence\"}, where answer is true when the reply meets the pass condition.";

export const judge = (gateway: Gateway, system: string, prompt: string, spent?: Spent): Promise<{ answer: boolean; why: string }> =>
  askJson(gateway, { ...JUDGE_CALL, system, prompt, spent }, ({ answer, why }) => {
    if (typeof answer !== "boolean") throw new Error("the judge gave no true or false");
    return { answer, why: String(why ?? "") };
  });
