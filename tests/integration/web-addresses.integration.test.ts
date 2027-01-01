import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const FOREIGN = "Harbour: the red buoy is loose.";

mappedTest("T-F5", ["F2.1"], async (step) => {
  const { person } = tako;
  let orders = 0;
  const mia = await person.makesBot("Mia", { "Pack the order": async () => `Packed ${++orders}.` });
  const shop = await person.makesAWebAddress(mia, "shop", "Pack the order");

  await step("A call to the right address starts the routine once, also when the service sends the same call again", async () => {
    expect(await shop.takes("Order 7", "delivery-7")).toBe(true);
    await person.findsOut("the order is packed", async () => expect(orders).toBe(1));
    await tako.isSwitchedOffAndOn();
    expect(await shop.takes("Order 7", "delivery-7")).toBe(true);
    expect(await shop.takes("Order 8", "delivery-8")).toBe(true);
    await person.findsOut("the next order is packed", async () => expect(orders).toBe(2));
  });
  await step("A wrong or an old address starts nothing", async () => {
    const newShop = await person.givesAnotherKeyTo("shop");
    expect(await shop.takes("Order 9", "delivery-9")).toBe(false);
    expect(await newShop.isMistyped().takes("Order 9", "delivery-9")).toBe(false);
    expect(await newShop.takes("Order 10", "delivery-10")).toBe(true);
    await person.findsOut("the order at the new address is packed", async () => expect(orders).toBe(3));
  });
});

mappedTest("T-F5", ["F2.2"], async (step) => {
  const { person } = tako;
  let heard = "";
  const rex = await person.makesBot("Rex", {
    "Watch the harbour": async (turn) => {
      heard = turn.heard;
      await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Harbour" }, fact: FOREIGN });
      return "I watched.";
    },
  });
  const harbour = await person.makesAWebAddress(rex, "harbour", "Watch the harbour");

  await step("The bot gets what the caller sends, and what it wants to remember of it waits for the person, as other people's words do", async () => {
    await harbour.takes(FOREIGN);
    await person.findsOut("the fact waits", async () => expect((await person.whatItRemembers(rex)).review.map(({ text }) => text)).toEqual([FOREIGN]));
    expect(heard).toContain(FOREIGN);
  });
});
