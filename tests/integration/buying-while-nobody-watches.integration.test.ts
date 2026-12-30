import { expect } from "vite-plus/test";
import { BEFORE_A_CHECK_IN, CHECK_IN_IS_OVER, visitsAndPressesTwice, willFindTheTeaUsedUp } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { PretendShop } from "../base/pretend-shop.ts";
import { takoForThisFile } from "../base/tako.ts";

const beforeAnyCheckIn = () => takoForThisFile({ permissionMode: "full", startsAt: BEFORE_A_CHECK_IN, botsHaveABrowser: true });
const oneTako = beforeAnyCheckIn(), otherTako = beforeAnyCheckIn();
const NOT_CONFIRMED = expect.stringContaining("has to be confirmed first");

mappedTest("T-F11", ["F5.4-one-order"], async (step) => {
  const shop = new PretendShop("market", "$5.00");
  let atTheShop: string[] = [];
  await shop.opens();
  await oneTako.person.addsRule("neverAsk", 'Tea at the "market", up to $5.00 in total');
  await willFindTheTeaUsedUp(oneTako, async (turn) => {
    await shop.isConfirmedBy(turn);
    atTheShop = await visitsAndPressesTwice(turn, shop);
  });
  await oneTako.clock.goesOnTo(CHECK_IN_IS_OVER);

  await step("Under a rule that names the tea, the shop and the highest total it buys, once, though the bot presses twice", async () => {
    expect(atTheShop).toEqual([expect.stringContaining("Orders so far: 1"), NOT_CONFIRMED]);
    expect(shop.orders).toBe(1);
  });
});

mappedTest("T-F11", ["F5.4-other-total"], async (step) => {
  const shop = new PretendShop("harbour", "$5.00");
  let atTheShop: string[] = [];
  await shop.opens();
  await otherTako.person.addsRule("neverAsk", 'Tea at the "harbour", up to $5.00 in total');
  await willFindTheTeaUsedUp(otherTako, async (turn) => {
    await shop.isConfirmedBy(turn);
    shop.asks = "$6.00";
    atTheShop = await visitsAndPressesTwice(turn, shop);
  });
  await otherTako.clock.goesOnTo(CHECK_IN_IS_OVER);

  await step("It buys nothing when the total that it was allowed isn't on the page", async () => {
    expect(atTheShop).toEqual([expect.stringContaining("can't find the total you gave, $5.00"), NOT_CONFIRMED]);
    expect(shop.orders).toBe(0);
  });
});
