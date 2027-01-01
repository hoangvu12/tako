import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });

mappedTest("T-Q1", ["Q1.1", "Q1.2"], async (step) => {
  const { person } = tako, { bots: [first] } = await person.asks<{ bots: WireBot[] }>("GET", "/api/bots");

  await step("The bot that waits in an empty Tako answers the first message once an AI is connected", async () => {
    await person.makesBot("Mia", { "Good morning": async () => "Good morning, Ada." });
    await person.writes(first!, "Good morning");
    await person.seesTheEndOfTheTurn(first!, "Good morning, Ada.");
  });
  await step("After a restart the welcome that was finished is not begun again", async () => {
    const completedAt = "2030-01-01T08:00:00.000Z";
    await person.asks("PUT", "/api/config", { onboarding: { completedAt, version: 1 } });
    await tako.isSwitchedOffAndOn();
    expect(await person.asks("GET", "/api/config")).toMatchObject({ onboarding: { completedAt } });
  });
});
