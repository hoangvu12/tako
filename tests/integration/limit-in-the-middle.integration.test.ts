import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { LimitReached, type Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000, REQUEST = "Note the milk, then the bread";
const notes = new PretendApp("notes", { add_note: "changes" });
const tako = takoForThisFile({ permissionMode: "full", offers: notes });
const adds = (text: string) => ({ app: "notes", action: "add_note", input: { text } });

const wasCutOffAndRemembers = ({ heard, knows }: Turn) => heard.includes("cut off") && knows.split(REQUEST).length > 2;

mappedTest("T-J6", ["J5.1"], async (step) => {
  const { person, clock } = tako, isOver = clock.now() + 10 * MINUTE;
  await person.signsInTo(notes, "ada");
  let asked = 0;
  const mia = await person.makesBot("Mia", {
    "Note the milk": async (turn) => {
      asked += 1;
      if (!wasCutOffAndRemembers(turn)) await turn.uses("run_app_action", adds("milk"));
      if (clock.now() < isOver) throw new LimitReached(isOver);
      await turn.uses("run_app_action", adds("bread"));
      return "Both are noted.";
    },
    "Is that all": async () => "That is all.",
  }, await tako.hasAClaudeAccount("home"));

  await step("A message that the limit cuts off in the middle waits, also over a restart, and goes on by itself after the reset", async () => {
    await person.writes(mia, REQUEST);
    await person.isTold(mia, "limit");
    await tako.isSwitchedOffAndOn();
    await clock.goesOnTo(isOver - MINUTE);
    expect(asked).toBe(1);
    await clock.goesOnTo(isOver + MINUTE);
    await person.seesTheEndOfTheTurn(mia, "Both are noted.");
  });
  await step("It does so once, and what was done before is not done again", async () => {
    await clock.goesOnTo(isOver + 5 * MINUTE);
    await person.writes(mia, "Is that all");
    await person.sees(mia, "That is all.");
    expect(asked).toBe(2);
    expect(notes.got.map(({ input }) => input)).toEqual([{ text: "milk" }, { text: "bread" }]);
  });
});
