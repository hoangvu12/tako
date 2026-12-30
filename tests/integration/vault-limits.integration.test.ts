import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-I2", ["I3.1"], async (step) => {
  const { person } = tako;
  for (const [relation, email] of [["sister", "ann.lee@example.com"], ["dentist", "practice@example.com"]]) await person.asks("POST", "/api/vault/contacts", { name: "Ann Lee", relation, emails: [email] });
  let said = "";
  const looksUp = (who: string, answer: string) => async (turn: Turn) => {
    said = await turn.uses("vault_contact", { action: "lookup", name: who, field: "email", purpose: "To send a card." });
    return answer;
  };
  const mia = await person.makesBot("Mia", { "Send Ann Lee a card": looksUp("Ann Lee", "I can't tell which Ann Lee you mean."), "I mean my dentist": looksUp("dentist", "The card is on its way.") });

  await step("Of two people with one name the bot gets no address, only the question which one", async () => {
    await person.writes(mia, "Send Ann Lee a card");
    await person.sees(mia, "I can't tell which Ann Lee you mean.");
    expect(said).toContain("ask the person which one");
    expect(said).not.toContain("@example.com");
  });

  await step("Told which one, it gets that address and not the other", async () => {
    await person.writes(mia, "I mean my dentist");
    await person.sees(mia, "The card is on its way.");
    expect(said).toContain("practice@example.com");
    expect(said).not.toContain("ann.lee@example.com");
  });
});
