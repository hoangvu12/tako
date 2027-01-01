import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "supervised" });

mappedTest("T-D1", ["D1.1"], async (step) => {
  const { person } = tako, look = { color: "purple", look: "shark-teeth", takoBody: "tall" };

  await step("A bot made with a name and a look stands there once, with that look, also after a restart", async () => {
    await person.asks("POST", "/api/bots", { name: "Robin", settings: look });
    const robins = async () => (await person.asks<{ bots: WireBot[] }>("GET", "/api/bots?messages=0")).bots.filter(({ name }) => name === "Robin");
    expect(await robins()).toMatchObject([look]);
    await tako.isSwitchedOffAndOn();
    expect(await robins()).toMatchObject([look]);
  });
});

mappedTest("T-D3", ["D3.1"], async (step) => {
  const { person } = tako;
  let knows = "";
  const mia = await person.makesBot("Mia", {
    "Good morning": async () => "Good morning.",
    "Good evening": async (turn) => { knows = turn.knows; return "Good evening."; },
  });
  const instructs = (soul: string) => person.asks("PATCH", `/api/bots/${mia.id}`, { soul });
  await instructs("Answer in rhymes.");
  await person.writes(mia, "Good morning");
  await person.seesTheEndOfTheTurn(mia, "Good morning.");

  await step("After a change of its instructions the very next message follows the new ones, and no longer the old", async () => {
    await instructs("Answer in riddles.");
    await person.writes(mia, "Good evening");
    await person.sees(mia, "Good evening.");
    expect(knows).toContain("Answer in riddles.");
    expect(knows).not.toContain("Answer in rhymes.");
  });
});
