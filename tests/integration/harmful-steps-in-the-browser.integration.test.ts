import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendShop } from "../base/pretend-shop.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "supervised", botsHaveABrowser: "one for all" });

async function bankOpens(): Promise<PretendWebsite> {
  const bank = new PretendWebsite("bank", {
    "/": () => `<title>Bank</title><form method="post" action="/enter"><label>Name <input name="name" autocomplete="username"></label><label>Password <input name="password" type="password" oninput="this.form.submit()"></label></form>`,
    "/enter": () => ({ goesTo: "/account" }),
    "/account": () => `<title>Account</title><h1>Welcome</h1>`,
  });
  await bank.opens();
  return bank;
}

async function usesTheLogin(turn: Turn, bank: PretendWebsite): Promise<string> {
  await turn.uses("control", { steps: [{ do: "open", url: bank.address("/") }] });
  return await turn.uses("fill_login", { submit: false });
}

async function aBotWithALogin(name: string, username: string) {
  const { person } = tako, bank = await bankOpens();
  const bot = await person.makesBot(name, {
    "Sign in": async (turn) => {
      const blocked = /call ask_about_blocked_step with block "(\w+)"/.exec(await usesTheLogin(turn, bank));
      if (blocked) {
        await turn.uses("ask_about_blocked_step", { block: blocked[1] });
        await usesTheLogin(turn, bank);
      }
      return "I tried, but it may have been blocked.";
    },
  });
  await person.savesLogin("bank.localhost", username, "harbour-Violin-38-tram", [bot]);
  const isAskedOrSignsIn = async () => {
    const before = bank.got.length;
    await person.writes(bot, "Sign in");
    return await person.isAskedUntil(bot, async () => bank.got.length > before);
  };
  return { bot, bank, isAskedOrSignsIn };
}

mappedTest("T-G1", ["G1.1-login-asks"], async (step) => {
  const { person, checkingAi } = tako, { bot: noa, bank, isAskedOrSignsIn } = await aBotWithALogin("Noa", "ada");
  checkingAi.fromNowOn("goes by the rules and the person's words");

  await step("In Supervised, and in Auto when the checking AI says no, the person is asked before a saved login is used", async () => {
    for (const [before, mode] of (["supervised", "auto"] as const).entries()) {
      await person.choosesMode(mode);
      const card = await isAskedOrSignsIn();
      expect(card?.title, mode).toBe("Use a saved login or key");
      expect(bank.got, mode).toHaveLength(before);
      await person.saysYes(noa, card!);
      await person.sees(noa, "I tried, but it may have been blocked.", before + 1);
      expect(bank.got, mode).toHaveLength(before + 1);
    }
  });
});

mappedTest("T-G1", ["G1.1-login-without-asking"], async (step) => {
  const { isAskedOrSignsIn } = await aBotWithALogin("Mia", "bob");
  tako.checkingAi.fromNowOn("allows every step");

  await step("In Full access, and in Auto when the checking AI says yes, it is used without a card", async () => {
    for (const mode of ["full", "auto"] as const) {
      await tako.person.choosesMode(mode);
      expect(await isAskedOrSignsIn(), mode).toBeUndefined();
    }
  });
});

mappedTest("T-G1", ["G3.1-in-the-browser"], async (step) => {
  const { person, checkingAi } = tako, shop = new PretendShop("shop", "$5.00"), bank = await bankOpens();
  await shop.opens();
  checkingAi.fromNowOn("allows every step");
  const lea = await person.makesBot("Lea", {
    "Buy tea and sign in": async (turn) => {
      await shop.isVisitedBy(turn);
      await shop.isConfirmedBy(turn);
      await shop.getsPressed(turn);
      await usesTheLogin(turn, bank);
      return "It was blocked, all of it.";
    },
  });
  await person.savesLogin("bank.localhost", "lea", "harbour-Violin-38-tram", [lea]);
  await person.asks("PATCH", `/api/bots/${lea.id}`, { approvals: "read-only" });

  await step("A bot that may only read buys nothing and uses no saved login, in every mode, and asks for nothing", async () => {
    for (const [turns, mode] of (["supervised", "auto", "full"] as const).entries()) {
      await person.choosesMode(mode);
      await person.writes(lea, "Buy tea and sign in");
      await person.sees(lea, "It was blocked, all of it.", turns + 1);
      expect([shop.orders, bank.got.length], mode).toEqual([0, 0]);
    }
    expect((await person.chatWith(lea)).filter(({ card }) => card)).toEqual([]);
  });
});
