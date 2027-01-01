import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { checksIn } from "../base/check-in-offers.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const at = (time: string) => Date.parse(`2030-05-06T${time}:00Z`);
const written: string[] = [];
let mainBot: WireBot;
const tako = takoForThisFile({ permissionMode: "full", startsAt: at("11:58") }, async ({ person }) => {
  mainBot = await person.turnsTheCheckInOn({
    ...checksIn("The oven is hot", async (turn) => {
      const text = `The oven is hot, message ${written.length + 1}.`;
      written.push(await turn.uses("check_in_message", { text, about: "the oven" }));
      return written.at(-1)!.includes("Not sent.") ? "I can't write to them again today." : "I wrote to them.";
    }),
    "Watch the oven": async (turn) => {
      for (const time of ["12:20", "12:40"]) await turn.uses("keep_track", { name: `Look at the oven at ${time}`, checkAgain: `2030-05-06T${time}` });
      return "I will.";
    },
    "Thanks": async () => "Any time.",
  });
  await person.wantsCheckIns("every two hours");
  await person.writes(mainBot, "Watch the oven, please");
  await person.sees(mainBot, "I will.");
});

mappedTest("T-F8", ["F5.2-two-a-day"], async (step) => {
  const { person, clock } = tako;
  const comes = async (number: number) => (await person.hasHeard(mainBot, `The oven is hot, message ${number}.`)).length;

  await step("After two messages in a day no third one comes, also over a restart", async () => {
    for (const [index, time] of ["12:02", "12:22"].entries()) {
      await clock.goesOnTo(at(time));
      await person.sees(mainBot, `The oven is hot, message ${index + 1}.`);
      await person.writes(mainBot, "Thanks");
      await person.sees(mainBot, "Any time.", index + 1);
    }
    await tako.isSwitchedOffAndOn();
    await clock.goesOnTo(at("12:50"));
    expect(written).toHaveLength(3);
    expect(written[2]).toContain("Not sent.");
    expect(await comes(3)).toBe(0);
  });
});
