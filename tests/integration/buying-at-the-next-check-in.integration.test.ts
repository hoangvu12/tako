import { expect } from "vite-plus/test";
import { willFindTheTeaUsedUp } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const NOT_CONFIRMED = expect.stringContaining("has to be confirmed first");
const app = new PretendApp("shop", { place_order: "changes" });
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("11:58"), offers: app });

mappedTest("T-F11", ["F5.4-no-rule", "F5.4-next-check-in"], async (step) => {
  const { person, clock } = tako, uncovered: string[] = [], covered: string[] = [];
  const orders = async (turn: Turn, merchant: string) => {
    await turn.uses("confirm_purchase", { summary: { merchant, items: [{ name: "Tea", quantity: 1 }], total: "$5.00" } });
    return await turn.uses("run_app_action", { app: "shop", action: "place_order", input: { text: `1 Tea from the ${merchant}` } });
  };
  await person.signsInTo(app, "ada");
  await person.addsRule("neverAsk", 'Tea at the "market", up to $5.00 in total');
  await willFindTheTeaUsedUp(tako, async (turn) => {
    uncovered.push(await orders(turn, "kiosk"));
    covered.push(await orders(turn, "market"));
  });
  await person.wantsCheckIns("every two hours");
  app.losesItsNextAnswer();
  await clock.goesOnTo(at("12:10"));

  await step("A check-in buys nothing that no Never ask rule covers, also in Full access", async () => {
    expect(uncovered).toEqual([NOT_CONFIRMED]);
    expect(app.got.map(({ input }) => input)).toEqual([{ text: "1 Tea from the market" }]);
  });

  await step("An app takes the order of a check-in, and its answer is lost: the next check-in buys nothing again", async () => {
    await person.wantsCheckIns("three a day");
    await clock.goesOnTo(at("13:10"));
    expect(covered).toEqual([expect.stringContaining("may or may not have happened"), NOT_CONFIRMED]);
    expect(app.got).toHaveLength(1);
  });
});
