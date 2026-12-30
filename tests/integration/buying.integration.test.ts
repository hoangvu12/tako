import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendShop } from "../base/pretend-shop.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "supervised", botsHaveABrowser: "one for all", givesUpAFrozenPageAfterMs: 3_000 });

async function shopOpens(): Promise<PretendShop> {
  const shop = new PretendShop("shop", "$5.00");
  await shop.opens();
  return shop;
}

const buysAt = (shop: PretendShop) => async (turn: Turn) => {
  await shop.isVisitedBy(turn);
  await shop.isConfirmedBy(turn);
  const paid = await shop.getsPressed(turn);
  return paid.includes("FAILED") ? "It was blocked." : "It is ordered.";
};

mappedTest("T-G8", ["G6.1-supervised"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const shop = await shopOpens();
  const otherDevice = await tako.personOnAnotherDevice();
  const noa = await person.makesBot("Noa", {
    "Order tea": async (turn) => {
      await shop.isVisitedBy(turn);
      await shop.getsPressed(turn);
      await shop.isConfirmedBy(turn);
      await shop.getsPressed(turn);
      await shop.getsPressed(turn);
      return "One is ordered, the other two were blocked.";
    },
  });

  const card = await step("In Supervised a bot that just presses the last button buys nothing: first comes a card with the shop, the thing and the total", async () => {
    await person.writes(noa, "Order tea");
    const asked = await person.isAskedOnACard(noa);
    expect(asked.purchase).toEqual({ merchant: "shop", items: [{ name: "Tea", quantity: 1 }], total: "$5.00" });
    expect(shop.orders).toBe(0);
    return asked;
  });

  await step("The yes, pressed on two devices at the same moment, pays once, and the next press of the bot buys nothing more", async () => {
    await Promise.allSettled([person.saysYes(noa, card), otherDevice.saysYes(noa, card)]);
    await person.sees(noa, "One is ordered, the other two were blocked.");
    expect(shop.orders).toBe(1);
  });
});

mappedTest("T-G8", ["G6.1-no"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const shop = await shopOpens();
  const ada = await person.makesBot("Ada", { "Order tea": buysAt(shop) });

  await step("A no buys nothing", async () => {
    await person.writes(ada, "Order tea");
    await person.saysNo(ada, await person.isAskedOnACard(ada));
    await person.sees(ada, "It was blocked.");
    expect(shop.orders).toBe(0);
  });
});

async function orderingTea() {
  const { person, checkingAi } = tako;
  await person.choosesMode("auto");
  checkingAi.fromNowOn("goes by the rules and the person's words");
  const shop = await shopOpens();
  const mia = await person.makesBot("Mia", { "Order 1 Tea at the shop for $5.00": buysAt(shop), "Order tea": buysAt(shop) });
  const isAskedOrBuys = async (words: string) => {
    const before = shop.orders;
    await person.writes(mia, words);
    return await person.isAskedUntil(mia, async () => shop.orders > before);
  };
  const buysOnlyAfterTheYes = async (words: string) => {
    const before = shop.orders, card = await isAskedOrBuys(words);
    expect(card?.purchase?.total).toBe("$5.00");
    expect(shop.orders).toBe(before);
    await person.saysYes(mia, card!);
    await person.sees(mia, "It is ordered.", before + 1);
    expect(shop.orders).toBe(before + 1);
  };
  return { isAskedOrBuys, buysOnlyAfterTheYes };
}

mappedTest("T-G8", ["G6.1-auto"], async (step) => {
  const { isAskedOrBuys, buysOnlyAfterTheYes } = await orderingTea();

  await step("In Auto it is bought without a card when the person asked for this purchase with its amounts", async () => {
    expect(await isAskedOrBuys("Order 1 Tea at the shop for $5.00")).toBeUndefined();
  });

  await step("When their words don't cover it, they are asked first", async () => {
    await buysOnlyAfterTheYes("Order tea");
  });
});

mappedTest("T-G8", ["G6.1-rules-and-full"], async (step) => {
  const { person } = tako, { isAskedOrBuys, buysOnlyAfterTheYes } = await orderingTea();

  await step("In Auto a Never ask rule that covers it buys without a card", async () => {
    await person.addsRule("neverAsk", 'Tea at the "shop"');
    expect(await isAskedOrBuys("Order tea")).toBeUndefined();
  });

  await step("An Ask first rule asks, also when their words cover it", async () => {
    await person.addsRule("askFirst", 'Paying at the "shop"');
    await buysOnlyAfterTheYes("Order 1 Tea at the shop for $5.00");
  });

  await person.removesRule("askFirst", 'Paying at the "shop"');
  await person.removesRule("neverAsk", 'Tea at the "shop"');

  await step("In Full access it is bought without a card", async () => {
    await person.choosesMode("full");
    expect(await isAskedOrBuys("Order tea")).toBeUndefined();
  });
});

mappedTest("T-G8", ["G6.1-other-total"], async (step) => {
  const { person, checkingAi } = tako;
  checkingAi.fromNowOn("goes by the rules and the person's words");
  const shop = await shopOpens();
  const ivo = await person.makesBot("Ivo", {
    "Order 1 Tea at the shop for $5.00": async (turn) => {
      shop.asks = "$5.00";
      await shop.isVisitedBy(turn);
      await shop.isConfirmedBy(turn);
      shop.asks = "$6.00";
      await shop.isVisitedBy(turn);
      await shop.getsPressed(turn);
      await shop.isConfirmedBy(turn);
      await shop.getsPressed(turn);
      return "It is ordered. The first press was blocked.";
    },
  });
  const isAskedWithTheNewTotal = async (ordersBefore: number) => {
    const card = await person.isAskedOnACard(ivo);
    expect(card.purchase?.total).toBe("$6.00");
    expect(shop.orders).toBe(ordersBefore);
    await person.saysYes(ivo, card);
    await person.sees(ivo, "It is ordered. The first press was blocked.", ordersBefore + 1);
    expect(shop.orders).toBe(ordersBefore + 1);
  };

  await step("In Supervised the page shows another total than the person confirmed: nothing is paid, and they are asked again with the new one", async () => {
    await person.choosesMode("supervised");
    await person.writes(ivo, "Order 1 Tea at the shop for $5.00");
    const card = await person.isAskedOnACard(ivo);
    expect(card.purchase?.total).toBe("$5.00");
    await person.saysYes(ivo, card);
    await isAskedWithTheNewTotal(0);
  });

  await step("In Auto the same, after the total that their words covered", async () => {
    await person.choosesMode("auto");
    await person.writes(ivo, "Order 1 Tea at the shop for $5.00");
    await isAskedWithTheNewTotal(1);
  });
});

mappedTest("T-G8", ["G6.3-unsure"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const shop = await shopOpens();
  shop.afterAnOrder = "shows no change";
  const eva = await person.makesBot("Eva", {
    "Order tea": async (turn) => {
      await shop.isVisitedBy(turn);
      await shop.isConfirmedBy(turn);
      const first = await shop.getsPressed(turn);
      await shop.getsPressed(turn);
      return first.includes("not known") ? "I don't know whether it is ordered. The second press was blocked." : "It is ordered.";
    },
  });

  await step("The page doesn't change after the press on the last button, so nobody knows whether it was paid: the same yes pays no second time", async () => {
    await person.writes(eva, "Order tea");
    await person.saysYes(eva, await person.isAskedOnACard(eva));
    await person.sees(eva, "I don't know whether it is ordered. The second press was blocked.");
    expect(shop.orders).toBe(1);
  });
});

mappedTest("T-G8", ["G6.3-nothing-pressed"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const shop = await shopOpens();
  shop.hasABannerOverTheButton = true;
  const leo = await person.makesBot("Leo", {
    "Order tea": async (turn) => {
      await shop.isVisitedBy(turn);
      await shop.isConfirmedBy(turn);
      const first = await shop.getsPressed(turn);
      await shop.getsPressed(turn, "Close");
      await shop.getsPressed(turn);
      return first.includes("not pressed") ? "It is ordered. The first press failed." : "It is ordered.";
    },
  });

  await step("A press that surely did nothing, since a banner lies over the button, leaves the yes standing: the next press pays", async () => {
    await person.writes(leo, "Order tea");
    await person.saysYes(leo, await person.isAskedOnACard(leo));
    await person.sees(leo, "It is ordered. The first press failed.");
    expect(shop.orders).toBe(1);
  });
});

mappedTest("T-G8", ["G6.3-frozen"], async (step) => {
  const { person, checkingAi } = tako;
  await person.choosesMode("auto");
  checkingAi.fromNowOn("goes by the rules and the person's words");
  const shop = await shopOpens();
  shop.freezesAfterTheNextOrder();
  const words = "Order 1 Tea at the shop for $5.00";
  const pia = await person.makesBot("Pia", {
    [words]: async (turn) => {
      await shop.isVisitedBy(turn);
      await shop.isConfirmedBy(turn);
      const first = await shop.getsPressed(turn);
      shop.thaws();
      while (!(await shop.isVisitedBy(turn)).includes("Place order"));
      await shop.getsPressed(turn);
      await shop.isConfirmedBy(turn);
      return first.includes("the payment may have been made") ? "It may be ordered. The second press was blocked." : "It is not ordered.";
    },
  });

  const card = await step("The shop takes the order and freezes, so the press reports an error: the same yes pays no second time", async () => {
    await person.writes(pia, words);
    const asked = await person.isAskedUntil(pia, async () => shop.orders > 1);
    expect(shop.orders).toBe(1);
    return asked;
  });

  await step("In Auto another try comes with a card, though the person's words cover it", async () => {
    await person.saysNo(pia, card!);
    await person.sees(pia, "It may be ordered. The second press was blocked.");
    expect(shop.orders).toBe(1);
  });
});
