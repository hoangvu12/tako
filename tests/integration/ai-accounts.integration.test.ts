import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const saysItsAccount: Answers = { "Which account": async ({ signedInAs }) => `I work with ${signedInAs}.` };

mappedTest("T-J2", ["J2.3"], async (step) => {
  const { person } = tako;
  const shop = await tako.hasAClaudeAccount("shop");
  const mia = await person.makesBot("Mia", saysItsAccount, shop);
  await person.writes(mia, "Which account?");
  await person.seesTheEndOfTheTurn(mia, "I work with shop.");

  await step("An account that a bot uses cannot be removed", async () => {
    expect(await person.isRefused("DELETE", `/api/instances/${shop.id}`)).toContain("Choose another account");
  });

  await step("Disconnected, its bots move to another AI and answer there", async () => {
    await person.asks("PATCH", `/api/instances/${shop.id}`, { hidden: true });
    await person.writes(mia, "Which account now?");
    await person.sees(mia, "I work with the web AI.");
  });
});

mappedTest("T-J2", ["J2.1"], async (step) => {
  const { person, claudeAccounts } = tako;
  const work = await tako.hasAClaudeAccount("work"), home = await tako.hasAClaudeAccount("home");
  const ann = await person.makesBot("Ann", saysItsAccount, work), ben = await person.makesBot("Ben", saysItsAccount, home);

  await step("Each of two bots answers with its own account of one AI", async () => {
    await person.writes(ann, "Which account?");
    await person.writes(ben, "Which account?");
    await person.sees(ann, "I work with work.");
    await person.sees(ben, "I work with home.");
  });

  await step("Signed out of one account, the bot on the other one still answers", async () => {
    await person.asks("POST", `/api/instances/${work.id}/auth/sign-out`, {});
    expect(claudeAccounts.signedOut).toEqual(["work"]);
    await person.writes(ben, "Which account now?");
    await person.sees(ben, "I work with home.", 2);
  });
});

mappedTest("T-J2", ["J2.2"], async (step) => {
  const { person, claudeAccounts } = tako;
  const team = await tako.hasAClaudeAccount("team"), other = await tako.hasAClaudeAccount("other");
  const kim = await person.makesBot("Kim", saysItsAccount, team), leo = await person.makesBot("Leo", saysItsAccount, team), noa = await person.makesBot("Noa", saysItsAccount, other);

  await step("Two bots start while the sign-in of their account must be renewed: it is renewed once and both answer", async () => {
    claudeAccounts.signInRunsOutSoon("team");
    const renewalEnds = claudeAccounts.holdsTheNextRenewal();
    await person.writes(kim, "Which account?");
    await claudeAccounts.beginsToRenew();
    await person.writes(leo, "Which account?");
    await person.writes(noa, "Which account?");
    await person.sees(noa, "I work with other.");
    renewalEnds();
    await person.sees(kim, "I work with team.");
    await person.sees(leo, "I work with team.");
    expect(claudeAccounts.renewals).toEqual(["team"]);
  });
});
