import { expect } from "vite-plus/test";
import { BEFORE_A_CHECK_IN, CHECK_IN_IS_OVER, visitsAndPressesTwice, willFindTheTeaUsedUp } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendShop } from "../base/pretend-shop.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full", startsAt: BEFORE_A_CHECK_IN, botsHaveABrowser: true });

mappedTest("T-F11", ["F5.4-doubt"], async (step) => {
  const shop = new PretendShop("station", "$5.00");
  let atTheShop: string[] = [];
  await shop.opens();
  shop.afterAnOrder = "shows no change";
  await tako.person.addsRule("neverAsk", 'Tea at the "station", up to $5.00 in total');
  await willFindTheTeaUsedUp(tako, async (turn) => {
    await shop.isConfirmedBy(turn);
    atTheShop = await visitsAndPressesTwice(turn, shop);
  });
  await tako.clock.goesOnTo(CHECK_IN_IS_OVER);

  await step("When the page doesn't change after the press, nobody knows whether it was paid: it presses no second time", async () => {
    expect(atTheShop).toEqual([expect.stringContaining("not known"), expect.stringContaining("has to be confirmed first")]);
    expect(shop.orders).toBe(1);
  });
});
