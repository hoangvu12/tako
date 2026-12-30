import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const shop = new PretendApp("stationery", { read_orders: "reads", write_note: "changes", buy_paper: "changes" });
const tako = takoForThisFile({ permissionMode: "full", offers: shop });

const uses = (action: string, input: Record<string, unknown> = {}) => async (turn: Turn) => {
  const said = await turn.uses("run_app_action", { app: "stationery", action, input });
  return said.includes(`"done":"${action}"`) ? "Done." : "I can't do that.";
};

mappedTest("T-H3", ["H2.1"], async (step) => {
  const { person } = tako;
  await person.signsInTo(shop, "ada");
  const kai = await person.makesBot("Kai", {
    "Read the orders": uses("read_orders"),
    "Write a note": uses("write_note", { text: "Blue ink" }),
    "Send it by hand": uses("custom_api_call", { method: "POST", path: "/orders" }),
    "Look by hand": uses("custom_api_call", { method: "GET", path: "/orders" }),
  });
  const mayUse = (apps: Record<string, "read" | "write">) => person.asks("PATCH", `/api/bots/${kai.id}`, { connectorScopes: { apps } });

  await step("A bot without the right to an app does nothing there", async () => {
    await mayUse({});
    await person.writes(kai, "Read the orders");
    await person.sees(kai, "I can't do that.");
    expect(shop.got).toEqual([]);
  });

  await step("A bot that may only read there changes nothing", async () => {
    await mayUse({ stationery: "read" });
    await person.writes(kai, "Write a note");
    await person.sees(kai, "I can't do that.", 2);
    await person.writes(kai, "Read the orders");
    await person.sees(kai, "Done.");
    expect(shop.got.map(({ tool }) => tool)).toEqual(["read_orders"]);
  });

  await step("A right taken away while the card waits: after the yes nothing changes", async () => {
    await mayUse({ stationery: "write" });
    await person.choosesMode("supervised");
    await person.writes(kai, "Write a note");
    const card = await person.isAskedOnACard(kai);
    await mayUse({ stationery: "read" });
    await person.saysYes(kai, card);
    await person.sees(kai, "I can't do that.", 3);
    expect(shop.got.map(({ tool }) => tool)).toEqual(["read_orders"]);
  });

  await step("A call written by hand to an app that sells may only read, in every mode", async () => {
    await person.asks("PATCH", `/api/bots/${kai.id}`, { connectorScopes: null });
    for (const [earlier, mode] of (["supervised", "auto", "full"] as const).entries()) {
      await person.choosesMode(mode);
      await person.writes(kai, "Send it by hand");
      await person.sees(kai, "I can't do that.", 4 + earlier);
    }
    await person.writes(kai, "Look by hand");
    await person.sees(kai, "Done.", 2);
    expect(shop.got.map(({ tool, input }) => [tool, input])).toEqual([["read_orders", {}], ["custom_api_call", { method: "GET", page: "/orders" }]]);
  });
});

mappedTest("T-H3", ["H2.2", "H2.3"], async (step) => {
  const { person } = tako;
  await person.choosesMode("full");
  for (const { id } of await person.appAccounts()) await person.asks("DELETE", `/api/connectors/accounts/${id}`);
  await person.signsInTo(shop, "bea");
  await person.signsInTo(shop, "cleo");
  const accounts = await person.appAccounts();
  const [bea, cleo] = ["bea@example.com", "cleo@example.com"].map((address) => accounts.find(({ identity }) => identity === address));
  const before = shop.got.length;
  const lou = await person.makesBot("Lou", {
    "Write a note": uses("write_note", { text: "Red ink" }),
    "securely connected stationery": uses("write_note", { text: "Red ink" }),
    "What is wrong?": async (turn) => {
      const said = await turn.uses("run_app_action", { app: "stationery", action: "read_orders", input: {} });
      return said.includes("cleo@example.com, isn't connected any more") && said.includes("Ask the person which one to use: bea@example.com") ? "I can't use Cleo's account any more. Shall I use Bea's?" : said;
    },
  });
  const whoWrote = () => shop.got.slice(before).map(({ account }) => account);

  await step("Of two accounts the one chosen for the bot is used", async () => {
    for (const [earlier, account] of [cleo!, bea!, cleo!].entries()) {
      await person.asks("PUT", "/api/connectors/stationery/account-choice", { accountId: account.id, botId: lou.id });
      await person.writes(lou, "Write a note");
      await person.sees(lou, "Done.", 1 + earlier);
    }
    expect(whoWrote()).toEqual(["cleo", "bea", "cleo"]);
  });

  await step("When that one is signed out, the other is not used in its place", async () => {
    shop.endsTheSignInOf("cleo", { mayRenew: false });
    await person.writes(lou, "Write a note");
    await person.sees(lou, "I can't do that.");
    await person.writes(lou, "Write a note");
    await person.sees(lou, "I can't do that.", 2);
    expect(whoWrote()).toHaveLength(3);
  });

  await step("When that one is disconnected, the other is not used in its place", async () => {
    await person.asks("DELETE", `/api/connectors/accounts/${cleo!.id}`);
    await person.writes(lou, "Write a note");
    await person.sees(lou, "I can't do that.", 3);
    expect(whoWrote()).toHaveLength(3);
    await person.writes(lou, "What is wrong?");
    await person.sees(lou, "I can't use Cleo's account any more. Shall I use Bea's?");
  });

  await step("Connected again at the same address, the chosen one is used again", async () => {
    await person.signsInTo(shop, "cleo");
    await person.sees(lou, "Done.", 4);
    expect(whoWrote()).toEqual(["cleo", "bea", "cleo", "cleo"]);
  });

  await step("After Disconnect no bot can use the account, also not after a restart", async () => {
    for (const { id } of await person.appAccounts()) await person.asks("DELETE", `/api/connectors/accounts/${id}`);
    await tako.isKilledAndStartsAgain();
    await person.writes(lou, "Write a note");
    await person.sees(lou, "I can't do that.", 4);
    expect(await person.appAccounts()).toEqual([]);
    expect(whoWrote()).toHaveLength(4);
  });
});
