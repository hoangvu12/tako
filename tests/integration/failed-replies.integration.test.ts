import { randomUUID } from "node:crypto";
import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const AN_HOUR_MS = 3_600_000;
const reasons = async (bot: WireBot) => (await tako.person.chatWith(bot)).flatMap(({ tool }) => tool?.reason ?? []);
const triesAgain = async (bot: WireBot, text: string) => {
  const { id } = (await tako.person.chatWith(bot)).findLast((message) => message.role === "user" && message.text === text)!;
  await tako.person.asks("POST", `/api/bots/${bot.id}/messages/${id}/edit`, { threadId: bot.threadId, text, sendId: randomUUID() });
};

mappedTest("T-A13", ["A9.1"], async (step) => {
  const { person, claudeAccounts } = tako, work = await tako.hasAClaudeAccount("work");
  const mia = await person.makesBot("Mia", { "Where is the owl": async () => "In the oak." }, work);

  await step("When the AI refuses the sign-in, the chat says that it is signed out", async () => {
    claudeAccounts.losesItsSignIn("work");
    await person.writes(mia, "Where is the owl?");
    await person.findsOut("the reply failed, and why", async () => expect(await reasons(mia)).toEqual(["signed_out"]));
  });
});

mappedTest("T-A13", ["A9.4"], async (step) => {
  const { person, clock } = tako;
  let isSilent = true;
  const mayFallSilent = async () => { if (isSilent) await new HeldWork("an AI that says nothing").isHeldHere(); };
  const ben = await person.makesBot("Ben", {
    "Where is the owl": async () => { const saysNothing = mayFallSilent(); isSilent = false; await saysNothing; return "In the oak."; },
    "Where is the frog": async () => { await mayFallSilent(); return "In the pond."; },
  });

  await step("An AI that falls silent is asked again, and its answer comes once", async () => {
    await person.writes(ben, "Where is the owl?");
    await clock.goesOnTo(clock.now() + AN_HOUR_MS, { mayCallsStayOpen: true });
    await person.seesTheEndOfTheTurn(ben, "In the oak.");
    expect(await person.hasHeard(ben, "In the oak.")).toHaveLength(1);
  });
  await step("When it stays silent the reply ends and says so, and Try again answers", async () => {
    isSilent = true;
    await person.picksBackups(ben);
    await person.writes(ben, "Where is the frog?");
    await clock.goesOnTo(clock.now() + AN_HOUR_MS, { mayCallsStayOpen: true });
    await person.waitsUntilFree(ben);
    expect(await reasons(ben)).toEqual(["timeout"]);
    isSilent = false;
    await triesAgain(ben, "Where is the frog?");
    await person.seesTheEndOfTheTurn(ben, "In the pond.");
  });
});
