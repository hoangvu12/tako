import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { GetsStuck } from "../base/gets-stuck.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { NEWS, PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}Z`);
const shop = new PretendApp("shop", {});
const ordersIn = (heard: string) => [...heard.split("Pack this order").at(-1)!.matchAll(/"text": "(.+)"/g)].map(([, order]) => order!);
const packs = new GetsStuck("packing the plates");
const packed: string[] = [];
let mia: WireBot;
const tako = takoForThisFile({ permissionMode: "full", offers: shop, startsAt: at("08:00") }, async ({ person }) => {
  await person.signsInTo(shop, "ada");
  shop.hasNews("ten cups");
  mia = await person.makesBot("Mia", {
    "Pack each order that comes": async (turn) => {
      const event = { app: "shop", name: NEWS, says: "When an order comes" };
      await turn.uses("create_trigger", { name: "orders", instructions: "Pack this order", when: "app_event", event });
      return "I will pack them.";
    },
    "Pack this order": async (turn) => {
      const ordered = ordersIn(turn.heard);
      if (ordered.includes("six plates")) await packs.theFirstTime();
      packed.push(...ordered);
      return `Packed: ${ordered.join(", ")}`;
    },
  });
  await person.writes(mia, "Pack each order that comes");
  await person.sees(mia, "I will pack them.");
});

mappedTest("T-F6", ["F3.1"], async (step) => {
  const { person, clock } = tako;
  const looksIntoTheShop = () => shop.isLookedInto(() => person.letsTheRoutineLook("orders", clock));

  await step("What was there before starts nothing", async () => {
    await looksIntoTheShop();
    shop.hasNews("one jug");
    await looksIntoTheShop();
    await person.sees(mia, "Packed: one jug");
    expect(packed).toEqual(["one jug"]);
  });
  await step("Something new starts it once", async () => {
    await looksIntoTheShop();
    expect(packed).toEqual(["one jug"]);
  });
  await step("After Tako was killed in the middle, the cut work and what came meanwhile are each done once, and nothing is repeated", async () => {
    shop.hasNews("six plates");
    await looksIntoTheShop();
    await packs.isInTheMiddle();
    shop.hasNews("two bowls");
    await tako.isKilledAndStartsAgain();
    await looksIntoTheShop();
    await person.sees(mia, "Packed: six plates");
    await person.sees(mia, "Packed: two bowls");
    await looksIntoTheShop();
    expect(packed).toEqual(["one jug", "six plates", "two bowls"]);
  });
});
