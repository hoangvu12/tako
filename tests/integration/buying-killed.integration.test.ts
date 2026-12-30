import { expect } from "vite-plus/test";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const shop = new PretendApp("shop", { place_order: "changes" });
const tako = takoForThisFile({ permissionMode: "supervised", offers: shop });

const ordersTea = (turn: Turn) => turn.uses("run_app_action", { app: "shop", action: "place_order", input: { text: "1 Tea" } });

mappedTest("T-G8", ["G6.1-killed"], async (step) => {
  const { person } = tako, restOfTheWork = new GetsStuck("the work after the purchase");
  await person.signsInTo(shop, "ada");
  const uma = await person.makesBot("Uma", {
    "Order tea": async (turn) => {
      await turn.uses("confirm_purchase", { summary: { merchant: "shop", items: [{ name: "Tea", quantity: 1 }], total: "$5.00" } });
      await ordersTea(turn);
      await restOfTheWork.theFirstTime();
      return "It is ordered.";
    },
    "Do it again": async (turn) => {
      await ordersTea(turn);
      return "It was blocked.";
    },
  });
  await person.writes(uma, "Order tea");
  await person.saysYes(uma, await person.isAskedOnACard(uma));
  await restOfTheWork.isInTheMiddle();
  await tako.isKilledAndStartsAgain();

  await step("Tako is killed after a purchase in an app: nothing is bought again, not by the work that was cut and not by another try of the bot", async () => {
    await person.isTold(uma, "so nothing is done twice");
    await person.writes(uma, "Do it again");
    await person.sees(uma, "It was blocked.");
    expect(restOfTheWork.times).toBe(1);
    expect(shop.got).toHaveLength(1);
  });
});
